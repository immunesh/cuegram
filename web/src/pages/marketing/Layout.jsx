import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Logo, IconChevron, IconMenu, IconX, IconArrowRight } from '../../components/Icons.jsx';
import { useAuth } from '../../lib/auth.jsx';

const MENUS = [
  {
    label: 'Products',
    items: [
      ['/product/speech-to-text', 'Speech-to-Text', 'Real-time and batch transcription'],
      ['/product/text-to-speech', 'Text-to-Speech', 'Natural voices with low latency'],
      ['/product/voice-agent', 'Voice Agent API', 'STT + LLM + TTS in one WebSocket'],
      ['/product/audio-intelligence', 'Audio Intelligence', 'Summaries, topics, intents, sentiment'],
    ],
  },
  {
    label: 'Solutions',
    items: [
      ['/product/voice-agent', 'Conversational AI', 'Build agents that talk and act'],
      ['/product/audio-intelligence', 'Contact centers', 'Analyze every customer call'],
      ['/product/speech-to-text', 'Meeting notes', 'Accurate, diarized transcripts'],
      ['/product/text-to-speech', 'Media & accessibility', 'Narration and captions at scale'],
    ],
  },
  {
    label: 'Developers',
    items: [
      ['/docs', 'Documentation', 'Guides and API reference'],
      ['/docs#listen', 'Speech-to-Text API', 'POST /v1/listen'],
      ['/docs#agent', 'Voice Agent API', 'wss://…/v1/agent/converse'],
      ['/console', 'API Playground', 'Try every API in your browser'],
    ],
  },
];

export default function MarketingLayout() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [banner, setBanner] = useState(() => localStorage.getItem('cg-banner') !== 'hidden');
  const [scrolled, setScrolled] = useState(false);
  const loc = useLocation();
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    setOpen(false);
    if (!loc.hash) window.scrollTo(0, 0);
  }, [loc.pathname, loc.hash]);

  return (
    <div className="site">
      {banner && loc.pathname === '/' && (
        <div className="banner">
          <div className="inner">
            <span>New: the Voice Agent API now supports function calling and bring-your-own LLM.</span>
            <Link to="/product/voice-agent" className="more">Learn more <IconArrowRight size={16} /></Link>
            <button className="icon-btn" aria-label="Dismiss banner" onClick={() => { localStorage.setItem('cg-banner', 'hidden'); setBanner(false); }}><IconX size={18} /></button>
          </div>
        </div>
      )}
      <header className={`site-nav ${scrolled || open ? 'solid' : ''}`}>
        <div className="inner">
          <Link to="/" aria-label="Cuegram home"><Logo /></Link>
          <nav className="nav-links" aria-label="Main">
            {MENUS.map((m) => (
              <div className="nav-item" key={m.label}>
                <button className="nav-link">{m.label} <IconChevron size={14} /></button>
                <div className="nav-menu">
                  {m.items.map(([to, title, desc]) => (
                    <Link key={title} to={to}><strong>{title}</strong><span>{desc}</span></Link>
                  ))}
                </div>
              </div>
            ))}
            <Link className="nav-link" to="/contact">Enterprise</Link>
            <Link className="nav-link" to="/pricing">Pricing</Link>
          </nav>
          <div className="nav-actions">
            <Link className="btn btn-outline hide-sm hide-md" to="/contact">Contact Us</Link>
            {user ? (
              <Link className="btn btn-primary hide-sm" to="/console">Open Console</Link>
            ) : (
              <>
                <Link className="btn btn-white hide-sm" to="/login">Log In</Link>
                <Link className="btn btn-primary hide-sm" to="/signup">Sign Up Free</Link>
              </>
            )}
            <button className="icon-btn mobile-toggle" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <IconX /> : <IconMenu />}</button>
          </div>
        </div>
        {open && (
          <div className="only-mobile nav-drawer" style={{ padding: '8px 16px 20px', display: 'grid', gap: 4, borderTop: '1px solid var(--border)' }}>
            {MENUS.flatMap((m) => m.items.slice(0, 2)).map(([to, title]) => <Link key={to + title} className="nav-link" to={to}>{title}</Link>)}
            <Link className="nav-link" to="/pricing">Pricing</Link>
            <Link className="nav-link" to="/docs">Docs</Link>
            <div className="row" style={{ marginTop: 8 }}>
              {user ? <Link className="btn btn-primary btn-block" to="/console">Open Console</Link> : <>
                <Link className="btn btn-white grow" to="/login">Log In</Link>
                <Link className="btn btn-primary grow" to="/signup">Sign Up Free</Link>
              </>}
            </div>
          </div>
        )}
      </header>
      <main><Outlet /></main>
      <Footer />
    </div>
  );
}

function Footer() {
  const cols = [
    ['Product', [['/product/speech-to-text', 'Speech-to-text API'], ['/product/text-to-speech', 'Text-to-speech API'], ['/product/voice-agent', 'Voice Agent API'], ['/product/audio-intelligence', 'Audio Intelligence API']]],
    ['Developers', [['/docs', 'Documentation'], ['/docs#errors', 'Errors & limits'], ['/console', 'API Playground'], ['/docs#management', 'Management API']]],
    ['Company', [['/pricing', 'Pricing'], ['/contact', 'Contact sales'], ['/signup', 'Sign up'], ['/login', 'Log in']]],
    ['Solutions', [['/product/voice-agent', 'Conversational AI'], ['/product/audio-intelligence', 'Speech analytics'], ['/product/speech-to-text', 'Meeting transcription'], ['/product/text-to-speech', 'Narration']]],
  ];
  return (
    <footer className="footer">
      <div className="inner">
        <div className="stack" style={{ alignContent: 'start' }}>
          <Logo />
          <p className="muted" style={{ maxWidth: 300, fontSize: 14 }}>Voice AI infrastructure: speech recognition, speech synthesis, voice agents and conversation intelligence, running on your own servers.</p>
        </div>
        {cols.map(([title, links]) => (
          <div key={title}>
            <h4>{title}</h4>
            {links.map(([to, label]) => <Link key={label} to={to}>{label}</Link>)}
          </div>
        ))}
      </div>
      <div className="legal">
        <span>© {new Date().getFullYear()} Cuegram</span>
        <span>Self-hosted voice AI platform</span>
      </div>
    </footer>
  );
}
