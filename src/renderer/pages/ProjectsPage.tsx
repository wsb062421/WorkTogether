import { useState } from "react";
import type {
  AppSnapshot,
  CreateProjectInput,
  MemberId,
  ProjectSummary
} from "@shared/contracts";

interface Props {
  snapshot: AppSnapshot;
  memberId: MemberId;
  onCreate: (input: CreateProjectInput) => Promise<void>;
  onSwitch: (projectId: string) => Promise<void>;
  onDelete: (projectId: string) => Promise<void>;
}

const SOURCE_LABEL: Record<ProjectSummary["source"], string> = {
  demo: "内置演示",
  init: "新仓库",
  clone: "GitHub 克隆"
};

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export default function ProjectsPage({
  snapshot,
  memberId,
  onCreate,
  onSwitch,
  onDelete
}: Props) {
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [repositoryName, setRepositoryName] = useState("");
  const [source, setSource] = useState<"init" | "clone">("init");
  const [repositoryUrl, setRepositoryUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const activeProject = snapshot.projects.find(
    (project) => project.id === snapshot.project.id
  );

  const submitCreate = async () => {
    setError(null);
    setBusy("create");
    try {
      await onCreate({
        actorId: memberId,
        name,
        repositoryName,
        source,
        repositoryUrl: source === "clone" ? repositoryUrl : undefined
      });
      setShowCreate(false);
      setName("");
      setRepositoryName("");
      setSource("init");
      setRepositoryUrl("");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(null);
    }
  };

  const switchProject = async (projectId: string) => {
    if (projectId === snapshot.project.id) return;
    setError(null);
    setBusy(projectId);
    try {
      await onSwitch(projectId);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(null);
    }
  };

  const deleteProject = async (projectId: string) => {
    setError(null);
    setBusy(`delete:${projectId}`);
    try {
      await onDelete(projectId);
      setDeleteTarget(null);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="projects-page">
      <section className="project-hero">
        <div>
          <p className="eyebrow">Projects</p>
          <h2>项目空间</h2>
          <p>
            每个项目拥有独立的需求、计划、任务、证据和本地工作目录。
            新建时可初始化空仓库，或克隆公开 Git 仓库。
          </p>
        </div>
        <button type="button" onClick={() => setShowCreate(true)}>
          新建项目
        </button>
      </section>

      {error && <div className="notice notice-error">{error}</div>}

      <div className="projects-layout">
        <section className="card projects-list-panel">
          <div className="section-title">
            <div>
              <p className="eyebrow">全部项目</p>
              <h2>{snapshot.projects.length} 个项目</h2>
            </div>
          </div>
          <div className="project-list">
            {snapshot.projects.map((project) => {
              const active = project.id === snapshot.project.id;
              const isDeleting = busy === `delete:${project.id}`;
              return (
                <article
                  key={project.id}
                  className={`project-list-item ${active ? "active" : ""}`}
                >
                  <button
                    type="button"
                    className="project-select-button"
                    disabled={busy !== null}
                    onClick={() => void switchProject(project.id)}
                  >
                    <span className="project-monogram">
                      {project.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="project-list-copy">
                      <strong>{project.name}</strong>
                      <small>{project.repositoryName}</small>
                      <span>
                        {project.requirementCount} 条需求 · {project.taskCount} 个任务
                      </span>
                    </span>
                    <span className={`source-tag source-${project.source}`}>
                      {SOURCE_LABEL[project.source]}
                    </span>
                  </button>
                  <div className="project-list-actions">
                    {active ? (
                      <span className="active-project-label">当前项目</span>
                    ) : (
                      <button
                        type="button"
                        className="button-secondary"
                        disabled={busy !== null}
                        onClick={() => void switchProject(project.id)}
                      >
                        切换
                      </button>
                    )}
                    {deleteTarget === project.id ? (
                      <>
                        <button
                          type="button"
                          className="button-danger"
                          disabled={busy !== null}
                          onClick={() => void deleteProject(project.id)}
                        >
                          {isDeleting ? "正在删除…" : "确认删除"}
                        </button>
                        <button
                          type="button"
                          className="button-secondary"
                          disabled={busy !== null}
                          onClick={() => setDeleteTarget(null)}
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="button-danger"
                        disabled={
                          busy !== null || snapshot.projects.length <= 1
                        }
                        onClick={() => setDeleteTarget(project.id)}
                      >
                        删除
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <aside className="card project-detail-panel">
          <p className="eyebrow">当前项目</p>
          <h2>{snapshot.project.name}</h2>
          <p className="muted-block">{snapshot.project.repositoryName}</p>
          <dl className="project-facts">
            <div>
              <dt>来源</dt>
              <dd>{activeProject ? SOURCE_LABEL[activeProject.source] : "未知"}</dd>
            </div>
            <div>
              <dt>计划版本</dt>
              <dd>
                {snapshot.project.planVersion > 0
                  ? `v${snapshot.project.planVersion}`
                  : "尚未生成"}
              </dd>
            </div>
            <div>
              <dt>本地工作目录</dt>
              <dd>{snapshot.project.workspaceDirectory}</dd>
            </div>
            <div>
              <dt>远端仓库</dt>
              <dd>{snapshot.project.repositoryUrl ?? "本地初始化"}</dd>
            </div>
          </dl>
          <div className="project-boundary-note">
            当前版本已支持项目隔离与仓库绑定。任务执行仍使用受控演示任务，
            自由对话式编码将在后续接入通用工具执行器。
          </div>
        </aside>
      </div>

      {showCreate && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="新建项目"
        >
          <div className="modal project-create-modal">
            <p className="eyebrow">Create Project</p>
            <h2>新建项目</h2>
            <p className="meta">
              每个项目会自动获得独立本地目录，不会覆盖其他项目的数据。
            </p>
            <label className="field">
              <span>项目名称</span>
              <input
                value={name}
                maxLength={80}
                placeholder="例如：课程作业协作"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="field">
              <span>仓库名称</span>
              <input
                value={repositoryName}
                maxLength={160}
                placeholder="例如：team/course-project"
                onChange={(event) => setRepositoryName(event.target.value)}
              />
            </label>
            <label className="field">
              <span>仓库来源</span>
              <select
                value={source}
                onChange={(event) =>
                  setSource(event.target.value as "init" | "clone")
                }
              >
                <option value="init">初始化空 Git 仓库</option>
                <option value="clone">克隆现有 Git 仓库</option>
              </select>
            </label>
            {source === "clone" && (
              <label className="field">
                <span>仓库地址</span>
                <input
                  value={repositoryUrl}
                  placeholder="https://github.com/user/repository.git"
                  onChange={(event) => setRepositoryUrl(event.target.value)}
                />
                <small className="meta">
                  私有仓库需要当前电脑的 Git 凭据已经配置完成。
                </small>
              </label>
            )}
            {error && <div className="notice notice-error">{error}</div>}
            <div className="action-row">
              <button
                type="button"
                disabled={
                  busy !== null ||
                  name.trim().length < 2 ||
                  repositoryName.trim().length < 2 ||
                  (source === "clone" && !repositoryUrl.trim())
                }
                onClick={() => void submitCreate()}
              >
                {busy === "create" ? "正在创建…" : "创建并进入"}
              </button>
              <button
                type="button"
                className="button-secondary"
                disabled={busy !== null}
                onClick={() => {
                  setShowCreate(false);
                  setError(null);
                }}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
