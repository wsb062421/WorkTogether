// src/renderer/components/Layout.tsx
import type { ReactNode } from "react";
import type { AppSnapshot, MemberId } from "@shared/contracts";

export type PageKey =
  | "projects"
  | "overview"
  | "requirements"
  | "tasks"
  | "impact"
  | "delivery";

interface LayoutProps {
  snapshot: AppSnapshot | null;
  memberId: MemberId;
  activePage: PageKey;
  error: string | null;
  onNavigate: (page: PageKey) => void;
  onSwitchProject: (projectId: string) => Promise<void>;
  children: ReactNode;
}

const NAV_ITEMS: { key: PageKey; label: string }[] = [
  { key: "projects", label: "项目管理" },
  { key: "overview", label: "项目总览" },
  { key: "requirements", label: "需求与计划" },
  { key: "tasks", label: "任务执行" },
  { key: "impact", label: "变更与交接" },
  { key: "delivery", label: "评审与交付" },
];

export default function Layout({
  snapshot,
  memberId,
  activePage,
  error,
  onNavigate,
  onSwitchProject,
  children,
}: LayoutProps) {
  const member = snapshot?.members.find((item) => item.id === memberId);
  const otherMember = snapshot?.members.find((item) => item.id !== memberId);
  const planVersion = snapshot?.project.planVersion
    ? `v${snapshot.project.planVersion}`
    : "尚未生成";

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <span className="brand-mark">WT</span>
          <div>
            <div className="brand">WorkTogether</div>
            <p className="sidebar-note">多人协作开发智能体</p>
          </div>
        </div>

        <div className="prototype-badge">
          <span className="prototype-dot" />
          预立项原型 · 本地运行
        </div>

        <p className="nav-label">工作台</p>
        <nav className="primary-nav" aria-label="主导航">
          {NAV_ITEMS.map((item, index) => (
            <span
              key={item.key}
              className={`nav-item ${activePage === item.key ? "active" : ""}`}
              onClick={() => onNavigate(item.key)}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onNavigate(item.key);
                }
              }}
            >
              <span className="nav-index">{String(index + 1).padStart(2, "0")}</span>
              <span>{item.label}</span>
            </span>
          ))}
        </nav>

        <div className="sidebar-card">
          <span className="sidebar-card-kicker">协作原则</span>
          <strong>证据先于结论</strong>
          <p>成员确认决定，智能体执行任务，系统保留测试与交接证据。</p>
        </div>

        <div className="sidebar-footer">
          <span>Research Prototype</span>
          <span>v0.1</span>
        </div>
      </aside>

      <section className="content">
        <header className="topbar">
          <div className="page-heading">
            <p className="eyebrow">WorkTogether / {NAV_ITEMS.find((item) => item.key === activePage)?.label}</p>
            <h1>{snapshot?.project.name ?? "正在连接本地服务"}</h1>
            <p className="page-subtitle">{snapshot?.project.repositoryName ?? "共享仓库正在载入"}</p>
          </div>
          <div className="topbar-status">
            <label className="project-switcher">
              <span className="status-label">当前项目</span>
              <select
                value={snapshot?.project.id ?? ""}
                disabled={!snapshot || snapshot.projects.length <= 1}
                onChange={(event) => {
                  void onSwitchProject(event.target.value);
                }}
              >
                {(snapshot?.projects ?? []).map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="member-chip">
              <span className={`dot ${member?.status === "online" ? "online" : "offline"}`} />
              <span className="member-copy">
                <strong>{member?.name}</strong>
                <small>{member?.role}</small>
              </span>
            </div>
            <div className="status-cluster">
              <span className="status-label">计划版本</span>
              <strong>{planVersion}</strong>
              <span className={`presence ${otherMember?.status === "online" ? "online" : "offline"}`}>
                <span />
                {otherMember?.name ?? "另一成员"} {otherMember?.status === "online" ? "在线" : "中断"}
              </span>
            </div>
          </div>
        </header>

        {error && (
          <section className="card error-card">
            <h2>操作失败</h2>
            <p>{error}</p>
          </section>
        )}

        <div className="page-content">{children}</div>
      </section>
    </main>
  );
}
