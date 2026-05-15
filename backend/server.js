require("dotenv").config();

const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const sdk = require("node-appwrite");

const app = express();

app.use(cors({
  origin: process.env.CLIENT_URL || "*",
  credentials: true
}));

app.use(express.json());
app.use(morgan("dev"));

const {
  APPWRITE_ENDPOINT,
  APPWRITE_PROJECT_ID,
  APPWRITE_API_KEY,
  APPWRITE_DATABASE_ID,
  USERS_TABLE_ID,
  PROJECTS_TABLE_ID,
  TASKS_TABLE_ID
} = process.env;

if (!APPWRITE_ENDPOINT || !APPWRITE_PROJECT_ID || !APPWRITE_API_KEY) {
  throw new Error("Missing Appwrite environment variables.");
}

const adminClient = new sdk.Client()
  .setEndpoint(APPWRITE_ENDPOINT)
  .setProject(APPWRITE_PROJECT_ID)
  .setKey(APPWRITE_API_KEY);

const tablesDB = new sdk.TablesDB(adminClient);
const users = new sdk.Users(adminClient);
const ID = sdk.ID;
const Query = sdk.Query;

function createPublicAccount() {
  const client = new sdk.Client()
    .setEndpoint(APPWRITE_ENDPOINT)
    .setProject(APPWRITE_PROJECT_ID);

  return new sdk.Account(client);
}

function createAccountFromSession(sessionSecret) {
  const client = new sdk.Client()
    .setEndpoint(APPWRITE_ENDPOINT)
    .setProject(APPWRITE_PROJECT_ID)
    .setSession(sessionSecret);

  return new sdk.Account(client);
}

function createAccountFromJWT(jwt) {
  const client = new sdk.Client()
    .setEndpoint(APPWRITE_ENDPOINT)
    .setProject(APPWRITE_PROJECT_ID);

  if (typeof client.setJWT === "function") {
    client.setJWT(jwt);
  } else {
    client.setSession(jwt);
  }

  return new sdk.Account(client);
}

function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function relationId(value) {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && value.$id) return value.$id;
  return null;
}

function relationIds(value) {
  if (!value) return [];

  if (Array.isArray(value)) {
    return value.map(relationId).filter(Boolean);
  }

  const id = relationId(value);
  return id ? [id] : [];
}

function isPastDate(value) {
  if (!value) return false;

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return false;

  return date.getTime() < Date.now();
}

function cleanUser(profile) {
  return {
    id: profile.$id,
    name: profile.name,
    email: profile.email,
    role: profile.role,
    avatar: profile.avatar || null
  };
}

async function getUserProfile(userId) {
  return tablesDB.getRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: USERS_TABLE_ID,
    rowId: userId
  });
}

async function getProjectById(projectId) {
  return tablesDB.getRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: PROJECTS_TABLE_ID,
    rowId: projectId
  });
}

async function getTaskById(taskId) {
  return tablesDB.getRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: TASKS_TABLE_ID,
    rowId: taskId
  });
}

function canReadProject(user, project) {
  if (user.role === "admin") return true;

  const memberIds = relationIds(project.members);
  const createdById = relationId(project.createdBy);

  return memberIds.includes(user.$id) || createdById === user.$id;
}

async function canReadTask(user, task) {
  if (user.role === "admin") return true;

  const assignedToId = relationId(task.assignedTo);

  if (assignedToId === user.$id) return true;

  const projectId = relationId(task.project);

  if (!projectId) return false;

  const project = await getProjectById(projectId);

  return canReadProject(user, project);
}

async function auth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7)
      : null;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authorization token is required"
      });
    }

    const account = createAccountFromJWT(token);
    const authUser = await account.get();

    const profile = await getUserProfile(authUser.$id);

    req.authUser = authUser;
    req.user = profile;

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token"
    });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({
      success: false,
      message: "Admin access required"
    });
  }

  next();
}

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Team Task Manager API is running"
  });
});

/* AUTH ROUTES */

app.post("/api/auth/signup", asyncHandler(async (req, res) => {
  const { name, email, password, avatar } = req.body;

  if (!name || !email || !password) {
    throw httpError(400, "Name, email, and password are required");
  }

  if (password.length < 8) {
    throw httpError(400, "Password must be at least 8 characters");
  }

  const existingProfiles = await tablesDB.listRows({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: USERS_TABLE_ID,
    queries: [Query.limit(1)]
  });

  const role = existingProfiles.rows.length === 0 ? "admin" : "member";

  const authUser = await users.create({
    userId: ID.unique(),
    email,
    password,
    name
  });

  try {
    const profile = await tablesDB.createRow({
      databaseId: APPWRITE_DATABASE_ID,
      tableId: USERS_TABLE_ID,
      rowId: authUser.$id,
      data: {
        name,
        email,
        role,
        avatar: avatar || null
      }
    });

    res.status(201).json({
      success: true,
      message: role === "admin"
        ? "Signup successful. First user is admin."
        : "Signup successful.",
      user: cleanUser(profile)
    });
  } catch (error) {
    await users.delete({ userId: authUser.$id }).catch(() => null);
    throw error;
  }
}));

app.post("/api/auth/login", asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    throw httpError(400, "Email and password are required");
  }

  const publicAccount = createPublicAccount();

  const session = await publicAccount.createEmailPasswordSession({
    email,
    password
  });

  let jwtResult;

  if (session.secret) {
    const sessionAccount = createAccountFromSession(session.secret);

    jwtResult = await sessionAccount.createJWT({
      duration: 3600
    });
  } else {
    jwtResult = await users.createJWT({
      userId: session.userId,
      sessionId: session.$id,
      duration: 3600
    });
  }

  const profile = await getUserProfile(session.userId);

  res.json({
    success: true,
    message: "Login successful",
    token: jwtResult.jwt,
    user: cleanUser(profile)
  });
}));

app.get("/api/auth/users", auth, requireAdmin, asyncHandler(async (req, res) => {
  const result = await tablesDB.listRows({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: USERS_TABLE_ID,
    queries: [
      Query.orderAsc("name"),
      Query.limit(100)
    ]
  });

  const usersList = result.rows.map(cleanUser);

  res.json({
    success: true,
    count: usersList.length,
    users: usersList
  });
}));

/* PROJECT ROUTES */

const projectStatuses = ["active", "completed", "archived"];

app.post("/api/projects", auth, requireAdmin, asyncHandler(async (req, res) => {
  const { title, description, status, dueDate, members } = req.body;

  if (!title) {
    throw httpError(400, "Project title is required");
  }

  const finalStatus = status || "active";

  if (!projectStatuses.includes(finalStatus)) {
    throw httpError(400, "Invalid project status");
  }

  const memberIds = Array.isArray(members) ? members : [];

  for (const userId of memberIds) {
    await getUserProfile(userId);
  }

  const project = await tablesDB.createRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: PROJECTS_TABLE_ID,
    rowId: ID.unique(),
    data: {
      title,
      description: description || null,
      status: finalStatus,
      dueDate: dueDate || null,
      createdBy: req.user.$id,
      members: memberIds
    }
  });

  res.status(201).json({
    success: true,
    message: "Project created",
    project
  });
}));

app.get("/api/projects", auth, asyncHandler(async (req, res) => {
  const { status } = req.query;

  const queries = [
    Query.orderDesc("$createdAt"),
    Query.limit(100)
  ];

  if (status && projectStatuses.includes(status)) {
    queries.push(Query.equal("status", status));
  }

  const result = await tablesDB.listRows({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: PROJECTS_TABLE_ID,
    queries
  });

  const projects = req.user.role === "admin"
    ? result.rows
    : result.rows.filter((project) => canReadProject(req.user, project));

  res.json({
    success: true,
    count: projects.length,
    projects
  });
}));

app.get("/api/projects/:id", auth, asyncHandler(async (req, res) => {
  const project = await getProjectById(req.params.id);

  if (!canReadProject(req.user, project)) {
    throw httpError(403, "You do not have access to this project");
  }

  res.json({
    success: true,
    project
  });
}));

app.patch("/api/projects/:id", auth, requireAdmin, asyncHandler(async (req, res) => {
  const { title, description, status, dueDate, members } = req.body;

  const data = {};

  if (title !== undefined) data.title = title;
  if (description !== undefined) data.description = description || null;
  if (dueDate !== undefined) data.dueDate = dueDate || null;

  if (status !== undefined) {
    if (!projectStatuses.includes(status)) {
      throw httpError(400, "Invalid project status");
    }

    data.status = status;
  }

  if (members !== undefined) {
    if (!Array.isArray(members)) {
      throw httpError(400, "members must be an array of user IDs");
    }

    for (const userId of members) {
      await getUserProfile(userId);
    }

    data.members = members;
  }

  const project = await tablesDB.updateRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: PROJECTS_TABLE_ID,
    rowId: req.params.id,
    data
  });

  res.json({
    success: true,
    message: "Project updated",
    project
  });
}));

app.delete("/api/projects/:id", auth, requireAdmin, asyncHandler(async (req, res) => {
  await tablesDB.deleteRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: PROJECTS_TABLE_ID,
    rowId: req.params.id
  });

  res.json({
    success: true,
    message: "Project deleted"
  });
}));

/* TASK ROUTES */

const taskPriorities = ["low", "medium", "high"];
const taskStatuses = ["todo", "in_progress", "completed"];

app.post("/api/tasks", auth, requireAdmin, asyncHandler(async (req, res) => {
  const {
    title,
    description,
    priority,
    status,
    dueDate,
    project,
    assignedTo
  } = req.body;

  if (!title) {
    throw httpError(400, "Task title is required");
  }

  if (!project) {
    throw httpError(400, "Project is required");
  }

  await getProjectById(project);

  if (assignedTo) {
    await getUserProfile(assignedTo);
  }

  const finalPriority = priority || "medium";
  const finalStatus = status || "todo";

  if (!taskPriorities.includes(finalPriority)) {
    throw httpError(400, "Invalid task priority");
  }

  if (!taskStatuses.includes(finalStatus)) {
    throw httpError(400, "Invalid task status");
  }

  const task = await tablesDB.createRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: TASKS_TABLE_ID,
    rowId: ID.unique(),
    data: {
      title,
      description: description || null,
      priority: finalPriority,
      status: finalStatus,
      dueDate: dueDate || null,
      project,
      assignedTo: assignedTo || null,
      createdBy: req.user.$id
    }
  });

  res.status(201).json({
    success: true,
    message: "Task created",
    task
  });
}));

app.get("/api/tasks", auth, asyncHandler(async (req, res) => {
  const { status, priority } = req.query;

  const queries = [
    Query.orderDesc("$createdAt"),
    Query.limit(100)
  ];

  if (status && taskStatuses.includes(status)) {
    queries.push(Query.equal("status", status));
  }

  if (priority && taskPriorities.includes(priority)) {
    queries.push(Query.equal("priority", priority));
  }

  const result = await tablesDB.listRows({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: TASKS_TABLE_ID,
    queries
  });

  let tasks = result.rows;

  if (req.user.role !== "admin") {
    const visibleTasks = [];

    for (const task of tasks) {
      if (await canReadTask(req.user, task)) {
        visibleTasks.push(task);
      }
    }

    tasks = visibleTasks;
  }

  res.json({
    success: true,
    count: tasks.length,
    tasks
  });
}));

app.get("/api/tasks/dashboard/summary", auth, asyncHandler(async (req, res) => {
  const taskResult = await tablesDB.listRows({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: TASKS_TABLE_ID,
    queries: [Query.limit(100)]
  });

  const projectResult = await tablesDB.listRows({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: PROJECTS_TABLE_ID,
    queries: [Query.limit(100)]
  });

  let tasks = taskResult.rows;
  let projects = projectResult.rows;

  if (req.user.role !== "admin") {
    const visibleTasks = [];

    for (const task of tasks) {
      if (await canReadTask(req.user, task)) {
        visibleTasks.push(task);
      }
    }

    tasks = visibleTasks;
    projects = projects.filter((project) => canReadProject(req.user, project));
  }

  res.json({
    success: true,
    summary: {
      projects: projects.length,
      tasks: tasks.length,
      todo: tasks.filter((task) => task.status === "todo").length,
      inProgress: tasks.filter((task) => task.status === "in_progress").length,
      completed: tasks.filter((task) => task.status === "completed").length,
      overdue: tasks.filter((task) => task.status !== "completed" && isPastDate(task.dueDate)).length
    },
    projects,
    tasks
  });
}));

app.get("/api/tasks/:id", auth, asyncHandler(async (req, res) => {
  const task = await getTaskById(req.params.id);

  if (!(await canReadTask(req.user, task))) {
    throw httpError(403, "You do not have access to this task");
  }

  res.json({
    success: true,
    task
  });
}));

app.patch("/api/tasks/:id", auth, asyncHandler(async (req, res) => {
  const task = await getTaskById(req.params.id);

  if (req.user.role !== "admin") {
    const assignedToId = relationId(task.assignedTo);

    if (assignedToId !== req.user.$id) {
      throw httpError(403, "You can update only your assigned tasks");
    }

    const keys = Object.keys(req.body);
    const onlyStatus = keys.length === 1 && keys[0] === "status";

    if (!onlyStatus) {
      throw httpError(403, "Members can update only task status");
    }

    if (!taskStatuses.includes(req.body.status)) {
      throw httpError(400, "Invalid task status");
    }

    const updated = await tablesDB.updateRow({
      databaseId: APPWRITE_DATABASE_ID,
      tableId: TASKS_TABLE_ID,
      rowId: req.params.id,
      data: {
        status: req.body.status
      }
    });

    return res.json({
      success: true,
      message: "Task status updated",
      task: updated
    });
  }

  const data = {};

  if (req.body.title !== undefined) data.title = req.body.title;
  if (req.body.description !== undefined) data.description = req.body.description || null;
  if (req.body.dueDate !== undefined) data.dueDate = req.body.dueDate || null;

  if (req.body.priority !== undefined) {
    if (!taskPriorities.includes(req.body.priority)) {
      throw httpError(400, "Invalid task priority");
    }

    data.priority = req.body.priority;
  }

  if (req.body.status !== undefined) {
    if (!taskStatuses.includes(req.body.status)) {
      throw httpError(400, "Invalid task status");
    }

    data.status = req.body.status;
  }

  if (req.body.project !== undefined) {
    await getProjectById(req.body.project);
    data.project = req.body.project;
  }

  if (req.body.assignedTo !== undefined) {
    if (req.body.assignedTo) {
      await getUserProfile(req.body.assignedTo);
    }

    data.assignedTo = req.body.assignedTo || null;
  }

  const updated = await tablesDB.updateRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: TASKS_TABLE_ID,
    rowId: req.params.id,
    data
  });

  res.json({
    success: true,
    message: "Task updated",
    task: updated
  });
}));

app.patch("/api/tasks/:id/status", auth, asyncHandler(async (req, res) => {
  const { status } = req.body;

  if (!taskStatuses.includes(status)) {
    throw httpError(400, "Invalid task status");
  }

  const task = await getTaskById(req.params.id);

  if (req.user.role !== "admin") {
    const assignedToId = relationId(task.assignedTo);

    if (assignedToId !== req.user.$id) {
      throw httpError(403, "You can update only your assigned task status");
    }
  }

  const updated = await tablesDB.updateRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: TASKS_TABLE_ID,
    rowId: req.params.id,
    data: {
      status
    }
  });

  res.json({
    success: true,
    message: "Task status updated",
    task: updated
  });
}));

app.patch("/api/tasks/:id/assign", auth, requireAdmin, asyncHandler(async (req, res) => {
  const { assignedTo } = req.body;

  if (!assignedTo) {
    throw httpError(400, "assignedTo user ID is required");
  }

  await getUserProfile(assignedTo);

  const updated = await tablesDB.updateRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: TASKS_TABLE_ID,
    rowId: req.params.id,
    data: {
      assignedTo
    }
  });

  res.json({
    success: true,
    message: "Task assigned",
    task: updated
  });
}));

app.delete("/api/tasks/:id", auth, requireAdmin, asyncHandler(async (req, res) => {
  await tablesDB.deleteRow({
    databaseId: APPWRITE_DATABASE_ID,
    tableId: TASKS_TABLE_ID,
    rowId: req.params.id
  });

  res.json({
    success: true,
    message: "Task deleted"
  });
}));

/* ERROR HANDLING */

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found"
  });
});

app.use((err, req, res, next) => {
  console.error("ERROR:", err);

  res.status(err.statusCode || 500).json({
    success: false,
    message: err.message || "Server error"
  });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});