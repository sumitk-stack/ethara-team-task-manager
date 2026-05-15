import { useEffect, useState } from "react";
import api from "../api/api";
import { useAuth } from "../context/AuthContext";

export default function Dashboard() {
  const { user, logout } = useAuth();

  const [summary, setSummary] = useState(null);
  const [projects, setProjects] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [users, setUsers] = useState([]);
  const [error, setError] = useState("");

  const [editingProjectId, setEditingProjectId] = useState(null);
  const [editingTaskId, setEditingTaskId] = useState(null);

  const [projectForm, setProjectForm] = useState({
    title: "",
    description: "",
    dueDate: "",
    members: [],
  });

  const [editProjectForm, setEditProjectForm] = useState({
    title: "",
    description: "",
    status: "active",
    dueDate: "",
    members: [],
  });

  const [taskForm, setTaskForm] = useState({
    title: "",
    description: "",
    priority: "medium",
    status: "todo",
    dueDate: "",
    project: "",
    assignedTo: "",
  });

  const [editTaskForm, setEditTaskForm] = useState({
    title: "",
    description: "",
    priority: "medium",
    status: "todo",
    dueDate: "",
    project: "",
    assignedTo: "",
  });

  const getRelationId = (value) => {
    if (!value) return "";
    if (typeof value === "string") return value;
    return value.$id || "";
  };

  const getRelationIds = (value) => {
    if (!value) return [];

    if (Array.isArray(value)) {
      return value
        .map((item) => {
          if (!item) return "";
          if (typeof item === "string") return item;
          return item.$id || "";
        })
        .filter(Boolean);
    }

    return [];
  };

  const formatDateForInput = (value) => {
    if (!value) return "";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "";

    return date.toISOString().slice(0, 16);
  };

  const loadDashboard = async () => {
    try {
      setError("");

      const res = await api.get("/tasks/dashboard/summary");

      setSummary(res.data.summary);
      setProjects(res.data.projects || []);
      setTasks(res.data.tasks || []);

      if (user?.role === "admin") {
        const usersRes = await api.get("/auth/users");
        setUsers(usersRes.data.users || []);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load dashboard");
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const createProject = async (e) => {
    e.preventDefault();

    try {
      await api.post("/projects", {
        title: projectForm.title,
        description: projectForm.description,
        status: "active",
        dueDate: projectForm.dueDate
          ? new Date(projectForm.dueDate).toISOString()
          : null,
        members: projectForm.members,
      });

      setProjectForm({
        title: "",
        description: "",
        dueDate: "",
        members: [],
      });

      loadDashboard();
    } catch (err) {
      alert(err.response?.data?.message || "Project creation failed");
    }
  };

  const startEditProject = (project) => {
    setEditingProjectId(project.$id);

    setEditProjectForm({
      title: project.title || "",
      description: project.description || "",
      status: project.status || "active",
      dueDate: formatDateForInput(project.dueDate),
      members: getRelationIds(project.members),
    });
  };

  const cancelEditProject = () => {
    setEditingProjectId(null);

    setEditProjectForm({
      title: "",
      description: "",
      status: "active",
      dueDate: "",
      members: [],
    });
  };

  const updateProject = async (e) => {
    e.preventDefault();

    try {
      await api.patch(`/projects/${editingProjectId}`, {
        title: editProjectForm.title,
        description: editProjectForm.description,
        status: editProjectForm.status,
        dueDate: editProjectForm.dueDate
          ? new Date(editProjectForm.dueDate).toISOString()
          : null,
        members: editProjectForm.members,
      });

      cancelEditProject();
      loadDashboard();
    } catch (err) {
      alert(err.response?.data?.message || "Project update failed");
    }
  };

  const deleteProject = async (projectId) => {
    const confirmDelete = window.confirm(
      "Delete this project? Related tasks may also be removed."
    );

    if (!confirmDelete) return;

    try {
      await api.delete(`/projects/${projectId}`);
      loadDashboard();
    } catch (err) {
      alert(err.response?.data?.message || "Project delete failed");
    }
  };

  const createTask = async (e) => {
    e.preventDefault();

    if (!taskForm.project) {
      alert("Select a project first");
      return;
    }

    try {
      await api.post("/tasks", {
        title: taskForm.title,
        description: taskForm.description,
        priority: taskForm.priority,
        status: taskForm.status,
        dueDate: taskForm.dueDate
          ? new Date(taskForm.dueDate).toISOString()
          : null,
        project: taskForm.project,
        assignedTo: taskForm.assignedTo || null,
      });

      setTaskForm({
        title: "",
        description: "",
        priority: "medium",
        status: "todo",
        dueDate: "",
        project: "",
        assignedTo: "",
      });

      loadDashboard();
    } catch (err) {
      alert(err.response?.data?.message || "Task creation failed");
    }
  };

  const startEditTask = (task) => {
    setEditingTaskId(task.$id);

    setEditTaskForm({
      title: task.title || "",
      description: task.description || "",
      priority: task.priority || "medium",
      status: task.status || "todo",
      dueDate: formatDateForInput(task.dueDate),
      project: getRelationId(task.project),
      assignedTo: getRelationId(task.assignedTo),
    });
  };

  const cancelEditTask = () => {
    setEditingTaskId(null);

    setEditTaskForm({
      title: "",
      description: "",
      priority: "medium",
      status: "todo",
      dueDate: "",
      project: "",
      assignedTo: "",
    });
  };

  const updateTask = async (e) => {
    e.preventDefault();

    if (!editTaskForm.project) {
      alert("Select a project first");
      return;
    }

    try {
      await api.patch(`/tasks/${editingTaskId}`, {
        title: editTaskForm.title,
        description: editTaskForm.description,
        priority: editTaskForm.priority,
        status: editTaskForm.status,
        dueDate: editTaskForm.dueDate
          ? new Date(editTaskForm.dueDate).toISOString()
          : null,
        project: editTaskForm.project,
        assignedTo: editTaskForm.assignedTo || null,
      });

      cancelEditTask();
      loadDashboard();
    } catch (err) {
      alert(err.response?.data?.message || "Task update failed");
    }
  };

  const updateStatus = async (taskId, status) => {
    try {
      await api.patch(`/tasks/${taskId}/status`, { status });
      loadDashboard();
    } catch (err) {
      alert(err.response?.data?.message || "Status update failed");
    }
  };

  const deleteTask = async (taskId) => {
    const confirmDelete = window.confirm("Delete this task?");

    if (!confirmDelete) return;

    try {
      await api.delete(`/tasks/${taskId}`);
      loadDashboard();
    } catch (err) {
      alert(err.response?.data?.message || "Task delete failed");
    }
  };

  return (
    <div className="dashboard">
      <header className="topbar">
        <div>
          <h1>Team Task Manager</h1>
          <p>
            Logged in as {user?.name} ({user?.role})
          </p>
        </div>

        <button onClick={logout}>Logout</button>
      </header>

      {error && <div className="error">{error}</div>}

      {summary && (
        <div className="stats-grid">
          <div className="stat-card">
            <span>Projects</span>
            <strong>{summary.projects}</strong>
          </div>

          <div className="stat-card">
            <span>Tasks</span>
            <strong>{summary.tasks}</strong>
          </div>

          <div className="stat-card">
            <span>Todo</span>
            <strong>{summary.todo}</strong>
          </div>

          <div className="stat-card">
            <span>In Progress</span>
            <strong>{summary.inProgress}</strong>
          </div>

          <div className="stat-card">
            <span>Completed</span>
            <strong>{summary.completed}</strong>
          </div>

          <div className="stat-card danger">
            <span>Overdue</span>
            <strong>{summary.overdue}</strong>
          </div>
        </div>
      )}

      {user?.role === "admin" && (
        <>
          <section className="section">
            <h2>Create Project</h2>

            <form className="data-card" onSubmit={createProject}>
              <label>Project title</label>
              <input
                type="text"
                value={projectForm.title}
                onChange={(e) =>
                  setProjectForm({ ...projectForm, title: e.target.value })
                }
                required
              />

              <label>Description</label>
              <input
                type="text"
                value={projectForm.description}
                onChange={(e) =>
                  setProjectForm({
                    ...projectForm,
                    description: e.target.value,
                  })
                }
              />

              <label>Due date</label>
              <input
                type="datetime-local"
                value={projectForm.dueDate}
                onChange={(e) =>
                  setProjectForm({ ...projectForm, dueDate: e.target.value })
                }
              />

              <label>Members</label>
              <select
                multiple
                value={projectForm.members}
                onChange={(e) =>
                  setProjectForm({
                    ...projectForm,
                    members: Array.from(
                      e.target.selectedOptions,
                      (option) => option.value
                    ),
                  })
                }
              >
                {users
                  .filter((u) => u.role === "member")
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
              </select>

              <button type="submit">Create Project</button>
            </form>
          </section>

          <section className="section">
            <h2>Create Task</h2>

            <form className="data-card" onSubmit={createTask}>
              <label>Task title</label>
              <input
                type="text"
                value={taskForm.title}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, title: e.target.value })
                }
                required
              />

              <label>Description</label>
              <input
                type="text"
                value={taskForm.description}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, description: e.target.value })
                }
              />

              <label>Project</label>
              <select
                value={taskForm.project}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, project: e.target.value })
                }
                required
              >
                <option value="">Select project</option>
                {projects.map((project) => (
                  <option key={project.$id} value={project.$id}>
                    {project.title}
                  </option>
                ))}
              </select>

              <label>Assign to</label>
              <select
                value={taskForm.assignedTo}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, assignedTo: e.target.value })
                }
              >
                <option value="">Unassigned</option>
                {users
                  .filter((u) => u.role === "member")
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
              </select>

              <label>Priority</label>
              <select
                value={taskForm.priority}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, priority: e.target.value })
                }
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>

              <label>Status</label>
              <select
                value={taskForm.status}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, status: e.target.value })
                }
              >
                <option value="todo">Todo</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>

              <label>Due date</label>
              <input
                type="datetime-local"
                value={taskForm.dueDate}
                onChange={(e) =>
                  setTaskForm({ ...taskForm, dueDate: e.target.value })
                }
              />

              <button type="submit">Create Task</button>
            </form>
          </section>
        </>
      )}

      <section className="section">
        <h2>Projects</h2>

        {projects.length === 0 ? (
          <p>No projects found.</p>
        ) : (
          <div className="card-list">
            {projects.map((project) => (
              <div className="data-card" key={project.$id}>
                {editingProjectId === project.$id ? (
                  <form onSubmit={updateProject}>
                    <label>Project title</label>
                    <input
                      type="text"
                      value={editProjectForm.title}
                      onChange={(e) =>
                        setEditProjectForm({
                          ...editProjectForm,
                          title: e.target.value,
                        })
                      }
                      required
                    />

                    <label>Description</label>
                    <input
                      type="text"
                      value={editProjectForm.description}
                      onChange={(e) =>
                        setEditProjectForm({
                          ...editProjectForm,
                          description: e.target.value,
                        })
                      }
                    />

                    <label>Status</label>
                    <select
                      value={editProjectForm.status}
                      onChange={(e) =>
                        setEditProjectForm({
                          ...editProjectForm,
                          status: e.target.value,
                        })
                      }
                    >
                      <option value="active">Active</option>
                      <option value="completed">Completed</option>
                      <option value="archived">Archived</option>
                    </select>

                    <label>Due date</label>
                    <input
                      type="datetime-local"
                      value={editProjectForm.dueDate}
                      onChange={(e) =>
                        setEditProjectForm({
                          ...editProjectForm,
                          dueDate: e.target.value,
                        })
                      }
                    />

                    <label>Members</label>
                    <select
                      multiple
                      value={editProjectForm.members}
                      onChange={(e) =>
                        setEditProjectForm({
                          ...editProjectForm,
                          members: Array.from(
                            e.target.selectedOptions,
                            (option) => option.value
                          ),
                        })
                      }
                    >
                      {users
                        .filter((u) => u.role === "member")
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.email})
                          </option>
                        ))}
                    </select>

                    <button type="submit">Save Project</button>

                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={cancelEditProject}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <h3>{project.title}</h3>
                    <p>{project.description || "No description"}</p>
                    <span>Status: {project.status}</span>

                    {user?.role === "admin" && (
                      <>
                        <button onClick={() => startEditProject(project)}>
                          Edit Project
                        </button>

                        <button
                          className="danger-btn"
                          onClick={() => deleteProject(project.$id)}
                        >
                          Delete Project
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <h2>Tasks</h2>

        {tasks.length === 0 ? (
          <p>No tasks found.</p>
        ) : (
          <div className="card-list">
            {tasks.map((task) => (
              <div className="data-card" key={task.$id}>
                {editingTaskId === task.$id ? (
                  <form onSubmit={updateTask}>
                    <label>Task title</label>
                    <input
                      type="text"
                      value={editTaskForm.title}
                      onChange={(e) =>
                        setEditTaskForm({
                          ...editTaskForm,
                          title: e.target.value,
                        })
                      }
                      required
                    />

                    <label>Description</label>
                    <input
                      type="text"
                      value={editTaskForm.description}
                      onChange={(e) =>
                        setEditTaskForm({
                          ...editTaskForm,
                          description: e.target.value,
                        })
                      }
                    />

                    <label>Project</label>
                    <select
                      value={editTaskForm.project}
                      onChange={(e) =>
                        setEditTaskForm({
                          ...editTaskForm,
                          project: e.target.value,
                        })
                      }
                      required
                    >
                      <option value="">Select project</option>
                      {projects.map((project) => (
                        <option key={project.$id} value={project.$id}>
                          {project.title}
                        </option>
                      ))}
                    </select>

                    <label>Assign to</label>
                    <select
                      value={editTaskForm.assignedTo}
                      onChange={(e) =>
                        setEditTaskForm({
                          ...editTaskForm,
                          assignedTo: e.target.value,
                        })
                      }
                    >
                      <option value="">Unassigned</option>
                      {users
                        .filter((u) => u.role === "member")
                        .map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name} ({u.email})
                          </option>
                        ))}
                    </select>

                    <label>Priority</label>
                    <select
                      value={editTaskForm.priority}
                      onChange={(e) =>
                        setEditTaskForm({
                          ...editTaskForm,
                          priority: e.target.value,
                        })
                      }
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>

                    <label>Status</label>
                    <select
                      value={editTaskForm.status}
                      onChange={(e) =>
                        setEditTaskForm({
                          ...editTaskForm,
                          status: e.target.value,
                        })
                      }
                    >
                      <option value="todo">Todo</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                    </select>

                    <label>Due date</label>
                    <input
                      type="datetime-local"
                      value={editTaskForm.dueDate}
                      onChange={(e) =>
                        setEditTaskForm({
                          ...editTaskForm,
                          dueDate: e.target.value,
                        })
                      }
                    />

                    <button type="submit">Save Task</button>

                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={cancelEditTask}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <h3>{task.title}</h3>
                    <p>{task.description || "No description"}</p>

                    <div className="task-meta">
                      <span>Priority: {task.priority}</span>
                      <span>Status: {task.status}</span>
                    </div>

                    <select
                      value={task.status}
                      onChange={(e) => updateStatus(task.$id, e.target.value)}
                    >
                      <option value="todo">Todo</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                    </select>

                    {user?.role === "admin" && (
                      <>
                        <button onClick={() => startEditTask(task)}>
                          Edit Task
                        </button>

                        <button
                          className="danger-btn"
                          onClick={() => deleteTask(task.$id)}
                        >
                          Delete Task
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}