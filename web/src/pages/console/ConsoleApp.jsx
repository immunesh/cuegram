import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../lib/auth.jsx';
import { api } from '../../lib/api.js';
import { Modal, Spinner, useToast } from '../../components/ui.jsx';
import {
  Logo, IconEar, IconMic, IconHeadset, IconBrain, IconHome, IconKey, IconChart, IconUsers, IconDollar, IconChevron,
  IconSidebar, IconSparkle, IconBook, IconBuilding, IconCheck, IconPlus, IconUser, IconLogout, IconMenu,
} from '../../components/Icons.jsx';
import { Backdrop, LiquidScene } from '../../components/Liquid.jsx';
import Dashboard from './Dashboard.jsx';
import ApiKeys from './ApiKeys.jsx';
import { UsageOverview, UsageLogs } from './Usage.jsx';
import Team from './Team.jsx';
import Billing from './Billing.jsx';
import Account from './Account.jsx';
import SttPlayground from '../playground/Stt.jsx';
import StreamingPlayground from '../playground/Streaming.jsx';
import TtsPlayground from '../playground/Tts.jsx';
import AgentPlayground from '../playground/Agent.jsx';
import IntelligencePlayground from '../playground/Intelligence.jsx';

const ProjectCtx = createContext(null);
export const useProject = () => useContext(ProjectCtx);

export default function ConsoleApp() {
  const { pid } = useParams();
  const { loading, user, projects } = useAuth();
  const [project, setProject] = useState(null);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    try {
      setProject(await api(`/projects/${pid}`));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [pid]);
  useEffect(() => { if (user) reload(); }, [user, reload]);

  if (loading) return <Center><Spinner size={28} /></Center>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (error?.status === 404 && projects.length) return <Navigate to={`/project/${projects[0].id}`} replace />;
  if (!project) return <Center><Spinner size={28} /></Center>;

  return (
    <ProjectCtx.Provider value={{ project, reload }}>
      <Shell>
        <Routes>
          <Route index element={<Dashboard />} />
          <Route path="keys" element={<ApiKeys />} />
          <Route path="usage" element={<UsageOverview />} />
          <Route path="usage/logs" element={<UsageLogs />} />
          <Route path="team" element={<Team />} />
          <Route path="billing" element={<Billing />} />
          <Route path="account" element={<Account />} />
          <Route path="playground/stt" element={<SttPlayground />} />
          <Route path="playground/stream" element={<StreamingPlayground />} />
          <Route path="playground/tts" element={<TtsPlayground />} />
          <Route path="playground/agent" element={<AgentPlayground />} />
          <Route path="playground/intelligence" element={<IntelligencePlayground />} />
          <Route path="*" element={<Navigate to="." replace />} />
        </Routes>
      </Shell>
    </ProjectCtx.Provider>
  );
}

const Center = ({ children }) => <div style={{ display: 'grid', placeItems: 'center', height: '100vh' }}>{children}</div>;

function Shell({ children }) {
  const { project } = useProject();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('cg-sidebar') === 'collapsed');
  const [mobileOpen, setMobileOpen] = useState(false);
  const loc = useLocation();
  const base = `/project/${project.id}`;
  useEffect(() => setMobileOpen(false), [loc.pathname]);
  const toggle = () => {
    localStorage.setItem('cg-sidebar', collapsed ? 'open' : 'collapsed');
    setCollapsed(!collapsed);
  };
  const inPath = (p) => loc.pathname.startsWith(base + p);

  return (
    <div className={`console ${collapsed ? 'collapsed' : ''}`}>
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`} aria-label="Console navigation">
        <div className="sidebar-head">
          <Link to={base}><Logo size={collapsed ? 18 : 24} text={!collapsed} /></Link>
          {!collapsed && <button className="icon-btn" onClick={toggle} aria-label="Collapse sidebar"><IconSidebar /></button>}
        </div>
        {collapsed && <button className="icon-btn" style={{ margin: '0 auto 8px' }} onClick={toggle} aria-label="Expand sidebar"><IconSidebar /></button>}
        <div className="sidebar-scroll">
          <div className="side-group">Explore</div>
          <Group icon={IconEar} label="Speech to Text" open={inPath('/playground/st')} to={`${base}/playground/stt`}>
            <NavLink end className={({ isActive }) => `side-sub ${isActive ? 'active' : ''}`} to={`${base}/playground/stream`}>Streaming: Live audio</NavLink>
            <NavLink end className={({ isActive }) => `side-sub ${isActive ? 'active' : ''}`} to={`${base}/playground/stt`}>Pre-recorded: Upload audio</NavLink>
          </Group>
          <SideLink to={`${base}/playground/tts`} icon={IconMic} label="Text to Speech" />
          <SideLink to={`${base}/playground/agent`} icon={IconHeadset} label="Voice Agent" />
          <SideLink to={`${base}/playground/intelligence`} icon={IconBrain} label="Text Intelligence" />
          <div className="side-group" style={{ marginTop: 18 }}>Manage</div>
          <SideLink to={base} end icon={IconHome} label="Dashboard" />
          <SideLink to={`${base}/keys`} icon={IconKey} label="API Keys" />
          <Group icon={IconChart} label="Usage" open={inPath('/usage')} to={`${base}/usage`}>
            <NavLink end className={({ isActive }) => `side-sub ${isActive ? 'active' : ''}`} to={`${base}/usage`}>Overview</NavLink>
            <NavLink end className={({ isActive }) => `side-sub ${isActive ? 'active' : ''}`} to={`${base}/usage/logs`}>Logs</NavLink>
          </Group>
          <SideLink to={`${base}/team`} icon={IconUsers} label="Project & Team" />
          <SideLink to={`${base}/billing`} icon={IconDollar} label="Billing" />
        </div>
        <div className="enterprise-card">
          <Link to="/contact" className="btn btn-block"><IconBuilding size={18} /> Enterprise</Link>
          {['Custom deployments', 'Volume discount', 'Dedicated support', 'SLAs & higher concurrency'].map((t) => (
            <div key={t} className="row" style={{ gap: 6 }}><IconCheck size={14} />{t}</div>
          ))}
          <span>Or <Link to={`${base}/billing`} className="accent">pick a plan →</Link></span>
        </div>
      </aside>
      {mobileOpen && <div className="overlay only-mobile" style={{ zIndex: 70 }} onClick={() => setMobileOpen(false)} />}
      <div className="main">
        <div className="console-art"><Backdrop drop={false} /><LiquidScene scene="page" animate={false} /></div>
        <TopBar onMenu={() => setMobileOpen(true)} />
        {children}
      </div>
    </div>
  );
}

function SideLink({ to, icon: Ic, label, end }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`} title={label}>
      <Ic /><span className="side-label">{label}</span>
    </NavLink>
  );
}

function Group({ icon: Ic, label, open: initiallyOpen, to, children }) {
  const [open, setOpen] = useState(initiallyOpen);
  const nav = useNavigate();
  useEffect(() => { if (initiallyOpen) setOpen(true); }, [initiallyOpen]);
  return (
    <>
      <button className={`side-link ${open ? 'open' : ''} ${initiallyOpen ? 'active' : ''}`} title={label}
        onClick={() => { if (!open) nav(to); setOpen(!open); }}>
        <Ic /><span className="side-label">{label}</span><IconChevron className="chev" size={16} />
      </button>
      {open && children}
    </>
  );
}

function useClickOutside(onOutside) {
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && onOutside();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [onOutside]);
  return ref;
}

function TopBar({ onMenu }) {
  const { project } = useProject();
  const { user, projects, logout, refresh } = useAuth();
  const [menu, setMenu] = useState(null);
  const [creating, setCreating] = useState(false);
  const close = useCallback(() => setMenu(null), []);
  // Each menu closes only itself: a press inside one counts as "outside" for the other.
  const projRef = useClickOutside(useCallback(() => setMenu((m) => (m === 'project' ? null : m)), []));
  const userRef = useClickOutside(useCallback(() => setMenu((m) => (m === 'user' ? null : m)), []));
  const nav = useNavigate();
  const base = `/project/${project.id}`;

  return (
    <header className="topbar">
      <button className="icon-btn only-mobile" onClick={onMenu} aria-label="Open navigation"><IconMenu /></button>
      <div className="project-switch" ref={projRef}>
        <button className="project-btn" onClick={() => setMenu(menu === 'project' ? null : 'project')} aria-haspopup="menu" aria-expanded={menu === 'project'}>
          <span className="avatar" /><span className="truncate">{project.name}</span><IconChevron size={16} />
        </button>
        {menu === 'project' && (
          <div className="dropdown" role="menu">
            {projects.map((p) => (
              <button key={p.id} role="menuitem" onClick={() => { close(); nav(`/project/${p.id}`); }}>
                <span className="avatar" style={{ width: 20, height: 20 }} />
                <span className="grow truncate">{p.name}</span>
                {p.id === project.id && <IconCheck size={16} style={{ color: 'var(--accent)' }} />}
              </button>
            ))}
            <div className="sep" />
            <button role="menuitem" onClick={() => { close(); setCreating(true); }}><IconPlus size={16} /> New project</button>
          </div>
        )}
      </div>
      <div className="row" style={{ marginLeft: 'auto', gap: 6 }}>
        <Link className="btn btn-ghost hide-sm" to={`${base}/playground/agent`}><IconSparkle size={18} /> Playground</Link>
        <Link className="btn btn-ghost hide-sm" to="/docs" target="_blank"><IconBook size={18} /> Documentation</Link>
        <Link className="btn btn-white" to={`${base}/keys?create=1`} aria-label="Free API Key"><IconKey size={18} /> <span className="hide-sm">Free API Key</span></Link>
        <div className="project-switch" ref={userRef}>
          <button className="project-btn" onClick={() => setMenu(menu === 'user' ? null : 'user')} aria-label="Account menu" aria-haspopup="menu" aria-expanded={menu === 'user'}>
            <span className="hide-sm truncate" style={{ maxWidth: 180 }}>{user.name}</span><IconChevron size={16} />
          </button>
          {menu === 'user' && (
            <div className="dropdown right" role="menu">
              <div style={{ padding: '8px 10px' }}><strong>{user.name}</strong><div className="muted" style={{ fontSize: 13 }}>{user.email}</div></div>
              <div className="sep" />
              <Link role="menuitem" to={`${base}/account`} onClick={close}><IconUser size={16} /> Account settings</Link>
              <Link role="menuitem" to="/" onClick={close}><IconHome size={16} /> Website</Link>
              <button role="menuitem" onClick={async () => { await logout(); nav('/'); }}><IconLogout size={16} /> Log out</button>
            </div>
          )}
        </div>
      </div>
      {creating && <NewProject onClose={() => setCreating(false)} onCreated={async (id) => { await refresh(); setCreating(false); nav(`/project/${id}`); }} />}
    </header>
  );
}

function NewProject({ onClose, onCreated }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const { id } = await api('/projects', { method: 'POST', body: { name } });
      toast('Project created', 'success');
      onCreated(id);
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  }
  return (
    <Modal title="Create a project" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p className="muted">Projects keep API keys, usage, billing and team members separate. Free credit applies to your first project only, so add credit in Billing before using a new one.</p>
        <label className="field"><span>Project name</span><input className="input" autoFocus required value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !name.trim()}>Create project</button>
        </div>
      </form>
    </Modal>
  );
}
