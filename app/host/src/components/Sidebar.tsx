import { useState } from "react";
import type { BasaltState, Chat } from "../types";

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  logo: "M4 6h16v4H4z M4 14h16v4H4z M4 10h10",
  collapse: "M15 6l-6 6 6 6",
  expand: "M9 6l6 6-6 6",
  plus: "M12 5v14 M5 12h14",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3",
  x: "M18 6L6 18 M6 6l12 12",
  models: "M4 6h16v12H4z M4 10h16",
  monitor: "M4 17V7 M12 17V3 M20 17v-6",
  logs: "M4 6h16v12H4z M8 10h8 M8 14h5",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.7 1.7 0 0 0-1.5 1z",
  skills: "M12 3l9 5-9 5-9-5z M3 13l9 5 9-5",
  load: "M12 3v10 M8 9l4 4 4-4 M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2",
  unload: "M12 21V11 M8 15l4-4 4 4 M4 6v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6",
};

interface Props {
  chats: Chat[];
  activeId: string | null;
  view: "chat" | "settings" | "logs" | "monitor" | "skills";
  basalt: BasaltState | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onView: (view: "settings" | "logs" | "monitor" | "skills") => void;
  onControlModel: (kind: "load" | "unload") => void;
  modelStarting?: boolean;
  loadsModel?: string | null;
}

export function Sidebar({ chats, activeId, view, basalt, collapsed, onToggleCollapse, onSelect, onNewChat, onView, onControlModel, modelStarting, loadsModel }: Props) {
  const nav: Array<{ id: "monitor" | "logs" | "settings" | "skills"; label: string; icon: string }> = [
    { id: "monitor", label: "Monitor", icon: ICONS.monitor },
    { id: "skills", label: "Skills", icon: ICONS.skills },
    { id: "logs", label: "Logs", icon: ICONS.logs },
    { id: "settings", label: "Settings", icon: ICONS.settings },
  ];
  const model = basalt?.loaded && basalt.model ? basalt.model : "No model loaded";
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? chats.filter((chat) => (chat.title || "New chat").toLowerCase().includes(needle) || chat.workspace.toLowerCase().includes(needle))
    : chats;

  return (
    <aside className={`sidebar ${collapsed ? "sidebar--collapsed" : ""}`}>
      <div className="sidebar__top">
        <div className="brand" title="BBDC">
          <Icon d={ICONS.logo} size={20} />
          {!collapsed && <span>BBDC</span>}
        </div>
        <button type="button" className="sidebar__collapse" title={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={onToggleCollapse}>
          <Icon d={collapsed ? ICONS.expand : ICONS.collapse} size={18} />
        </button>
      </div>

      <button type="button" className="sidebar__new" onClick={onNewChat}>
        <Icon d={ICONS.plus} size={18} />
        {!collapsed && <span>New chat</span>}
      </button>

      {!collapsed &&
        (searchOpen ? (
          <div className="sidebar__search">
            <Icon d={ICONS.search} size={16} />
            <input
              autoFocus
              value={query}
              placeholder="Search chats..."
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setQuery("");
                  setSearchOpen(false);
                }
              }}
            />
            <button
              type="button"
              title="Close search"
              onClick={() => {
                setQuery("");
                setSearchOpen(false);
              }}
            >
              <Icon d={ICONS.x} size={14} />
            </button>
          </div>
        ) : (
          <div className="sidebar__chats-head">
            <span>Chats</span>
            <button type="button" title="Search chats" onClick={() => setSearchOpen(true)}>
              <Icon d={ICONS.search} size={16} />
            </button>
          </div>
        ))}

      <div className="chat-list">
        {filtered.map((chat) => (
          <button
            key={chat.id}
            className={`chat-item ${chat.id === activeId ? "active" : ""}`}
            onClick={() => onSelect(chat.id)}
            title={collapsed ? chat.title || "New chat" : chat.workspace}
          >
            <span className="chat-title">{chat.title || "New chat"}</span>
            {!collapsed && <span className="chat-meta">{chat.mode}{chat.model ? ` · ${chat.model}` : ""}</span>}
          </button>
        ))}
        {filtered.length === 0 && <p className="sidebar__empty">{needle ? "No chats match." : "No chats yet."}</p>}
      </div>

      <div className="side-footer">
        <div className="model-card">
          <div className="model-card__head">
            <Icon d={ICONS.models} size={18} />
            {!collapsed && <span className="model-card__title" title={model}>{model}</span>}
            <button
              type="button"
              className={`model-card__action ${basalt?.loaded ? "is-unload" : ""}`}
              disabled={modelStarting}
              title={
                basalt?.loaded
                  ? "Unload the model"
                  : modelStarting
                    ? "Loading the model…"
                    : basalt?.running
                      ? "Load the selected model"
                      : "Start Basalt and load the selected model"
              }
              onClick={() => onControlModel(basalt?.loaded ? "unload" : "load")}
            >
              {collapsed ? (
                <Icon d={basalt?.loaded ? ICONS.unload : ICONS.load} size={16} />
              ) : basalt?.loaded ? (
                "Unload"
              ) : modelStarting ? (
                "Starting…"
              ) : (
                "Load"
              )}
            </button>
          </div>
          {!collapsed && !basalt?.loaded && (
            <>
              <p className="model-card__meta" title={basalt?.lastError ?? undefined}>
                {modelStarting ? "Loading the model…" : basalt?.lastError || "No model loaded"}
              </p>
              {loadsModel && <p className="model-card__meta">Loads: {loadsModel}</p>}
              {modelStarting && <div className="model-card__progress" aria-hidden="true" />}
            </>
          )}
        </div>
        <nav className="side-nav">
          {nav.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`side-nav__item ${view === item.id ? "active" : ""}`}
              onClick={() => onView(item.id)}
              title={collapsed ? item.label : undefined}
            >
              <Icon d={item.icon} size={18} />
              {!collapsed && <span>{item.label}</span>}
            </button>
          ))}
        </nav>
      </div>
    </aside>
  );
}
