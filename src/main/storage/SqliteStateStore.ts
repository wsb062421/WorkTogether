import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  AppSnapshot,
  ProjectSummary
} from "@shared/contracts";
import { createSeedState } from "../seed";

interface StateRow {
  id: string;
  payload: string;
  updated_at: string;
}

interface LegacyStateRow {
  payload: string;
}

interface SettingRow {
  value: string;
}

const ACTIVE_PROJECT_KEY = "active_project_id";

export class SqliteStateStore {
  private readonly database: DatabaseSync;

  constructor(databasePath: string) {
    mkdirSync(dirname(databasePath), { recursive: true });
    this.database = new DatabaseSync(databasePath);
    this.database.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS app_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS project_states (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    this.ensureInitialProject();
  }

  load(): AppSnapshot {
    const activeId = this.activeProjectId();
    if (!activeId) {
      throw new Error("没有可用的项目");
    }
    return this.loadProject(activeId);
  }

  loadProject(projectId: string): AppSnapshot {
    const row = this.database
      .prepare(
        "SELECT id, payload, updated_at FROM project_states WHERE id = ?"
      )
      .get(projectId) as StateRow | undefined;
    if (!row) {
      throw new Error("项目不存在");
    }
    const snapshot = this.normalizeSnapshot(
      JSON.parse(row.payload) as AppSnapshot
    );
    snapshot.projects = this.listProjects();
    return snapshot;
  }

  save(state: AppSnapshot): void {
    this.database
      .prepare(
        `INSERT INTO project_states (id, payload, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at`
      )
      .run(
        state.project.id,
        JSON.stringify({ ...state, projects: [] }),
        state.updatedAt
      );
    this.setActiveProject(state.project.id);
  }

  createProject(state: AppSnapshot): void {
    const existing = this.database
      .prepare("SELECT id FROM project_states WHERE id = ?")
      .get(state.project.id);
    if (existing) {
      throw new Error("项目已存在");
    }
    this.database
      .prepare(
        "INSERT INTO project_states (id, payload, updated_at) VALUES (?, ?, ?)"
      )
      .run(
        state.project.id,
        JSON.stringify({ ...state, projects: [] }),
        state.updatedAt
      );
    this.setActiveProject(state.project.id);
  }

  replaceProject(state: AppSnapshot): void {
    this.database
      .prepare(
        `INSERT INTO project_states (id, payload, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at`
      )
      .run(
        state.project.id,
        JSON.stringify({ ...state, projects: [] }),
        state.updatedAt
      );
    this.setActiveProject(state.project.id);
  }

  setActiveProject(projectId: string): void {
    const row = this.database
      .prepare("SELECT id FROM project_states WHERE id = ?")
      .get(projectId);
    if (!row) {
      throw new Error("项目不存在");
    }
    this.database
      .prepare(
        `INSERT INTO app_settings (key, value)
         VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(ACTIVE_PROJECT_KEY, projectId);
  }

  deleteProject(projectId: string): AppSnapshot {
    const countRow = this.database
      .prepare("SELECT COUNT(*) AS count FROM project_states")
      .get() as { count: number };
    if (Number(countRow.count) <= 1) {
      throw new Error("至少需要保留一个项目");
    }
    const activeId = this.activeProjectId();
    this.database
      .prepare("DELETE FROM project_states WHERE id = ?")
      .run(projectId);
    if (activeId !== projectId) {
      return this.loadProject(activeId ?? this.firstProjectId().id);
    }
    const next = this.firstProjectId();
    this.setActiveProject(next.id);
    return this.loadProject(next.id);
  }

  listProjects(): ProjectSummary[] {
    const rows = this.database
      .prepare(
        "SELECT id, payload, updated_at FROM project_states ORDER BY updated_at DESC"
      )
      .all() as unknown as StateRow[];
    return rows.map((row) => {
      const snapshot = this.normalizeSnapshot(
        JSON.parse(row.payload) as AppSnapshot
      );
      return {
        id: snapshot.project.id,
        name: snapshot.project.name,
        repositoryName: snapshot.project.repositoryName,
        repositoryUrl: snapshot.project.repositoryUrl,
        workspaceDirectory: snapshot.project.workspaceDirectory,
        source: snapshot.project.source,
        planVersion: snapshot.project.planVersion,
        requirementCount: snapshot.requirements.length,
        taskCount: snapshot.tasks.length,
        createdAt: snapshot.project.createdAt,
        updatedAt: snapshot.project.updatedAt
      };
    });
  }

  reset(): AppSnapshot {
    this.database.exec("DELETE FROM project_states; DELETE FROM app_settings;");
    const seed = createSeedState();
    this.createProject(seed);
    return this.load();
  }

  close(): void {
    this.database.close();
  }

  private ensureInitialProject(): void {
    const count = this.database
      .prepare("SELECT COUNT(*) AS count FROM project_states")
      .get() as { count: number };
    if (Number(count.count) > 0) {
      const activeId = this.activeProjectId();
      if (!activeId) {
        const first = this.database
          .prepare(
            "SELECT id FROM project_states ORDER BY updated_at DESC LIMIT 1"
          )
          .get() as { id: string } | undefined;
        if (first) {
          this.setActiveProject(first.id);
        }
      }
      return;
    }

    const legacy = this.database
      .prepare("SELECT payload FROM app_state WHERE id = 1")
      .get() as LegacyStateRow | undefined;
    const initial = legacy
      ? this.normalizeSnapshot(
          JSON.parse(legacy.payload) as AppSnapshot
        )
      : createSeedState();
    this.createProject(initial);
  }

  private activeProjectId(): string | null {
    const row = this.database
      .prepare("SELECT value FROM app_settings WHERE key = ?")
      .get(ACTIVE_PROJECT_KEY) as SettingRow | undefined;
    return row?.value ?? null;
  }

  private firstProjectId(): { id: string } {
    const next = this.database
      .prepare(
        "SELECT id FROM project_states ORDER BY updated_at DESC LIMIT 1"
      )
      .get() as { id: string } | undefined;
    if (!next) {
      throw new Error("删除后没有可用的项目");
    }
    return next;
  }

  private normalizeSnapshot(snapshot: AppSnapshot): AppSnapshot {
    return {
      ...snapshot,
      schemaVersion: 1,
      projects: [],
      project: {
        ...snapshot.project,
        repositoryUrl: snapshot.project.repositoryUrl ?? null,
        workspaceDirectory:
          snapshot.project.workspaceDirectory ??
          (snapshot.project.id === "project-demo"
            ? "demo-workspace"
            : `projects/${snapshot.project.id}`),
        source: snapshot.project.source ?? "demo"
      }
    };
  }
}
