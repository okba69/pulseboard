import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Lightbulb, Menu, Plus, Search, ShieldCheck, Sparkles, ThumbsUp, UserRound, X } from 'lucide-react';
import { AUTH_ERROR_MESSAGE, authenticateDemo, buildAuthUrl, clearDemoMode, isDemoModePersisted, persistDemoMode, type AuthenticatedUser, parseLoginResponse, parseSessionResponse, type PublicAuthUser, type RecognizedSession } from './auth';
import { PrivateWorkspace } from './PrivateWorkspace';
import { getConfiguredWorkspaceId } from './workspace';
import { shouldRenderPrivateWorkspace } from './private-workspace-visibility';
import { SaaSDirectory } from './SaaSDirectory';
import { CreatorWorkspace } from './CreatorWorkspace';
import './styles.css';

type Status = 'À étudier' | 'Planifié' | 'En cours' | 'Terminé';
type Idea = { id: string; title: string; description: string; status: Status; votes: number; createdAt: string; tags: string[] };
type Store = { version: 1; ideas: Idea[]; voted: string[] };
const KEY = 'pulseboard-store-v1';
const seed: Idea[] = [
 {id:'1',title:'Mode sombre',description:'Une interface plus confortable pour travailler tard ou dans un environnement peu éclairé.',status:'Planifié',votes:42,createdAt:'2024-05-11',tags:['Design','Accessibilité']},
 {id:'2',title:'Intégration Slack',description:'Recevoir les mises à jour de vos idées directement dans vos canaux favoris.',status:'En cours',votes:36,createdAt:'2024-05-08',tags:['Intégration']},
 {id:'3',title:'Application mobile',description:'Consulter et partager les retours de votre communauté, même en déplacement.',status:'À étudier',votes:28,createdAt:'2024-05-03',tags:['Mobile']},
 {id:'4',title:'Historique des changements',description:'Comprendre comment chaque suggestion évolue au fil du temps.',status:'Terminé',votes:24,createdAt:'2024-04-19',tags:['Transparence']},
 {id:'5',title:'Votes privés',description:'Permettre à chacun de voter librement sur les sujets qui comptent.',status:'À étudier',votes:17,createdAt:'2024-04-12',tags:['Communauté']},
 {id:'6',title:'Notifications email',description:'Rester informé des réponses et avancées sans ouvrir le tableau.',status:'Planifié',votes:14,createdAt:'2024-04-08',tags:['Communication']},
];
const statuses: Status[] = ['À étudier','Planifié','En cours','Terminé'];
const colors: Record<Status,string> = {'À étudier':'purple','Planifié':'blue','En cours':'orange','Terminé':'green'};
function isIdea(value: unknown): value is Idea {
 const idea = value as Partial<Idea> | null;
 return !!idea && typeof idea === 'object' && typeof idea.id === 'string' && idea.id.length > 0 &&
  typeof idea.title === 'string' && idea.title.length > 0 && typeof idea.description === 'string' &&
  statuses.includes(idea.status as Status) && typeof idea.votes === 'number' && Number.isInteger(idea.votes) && idea.votes >= 0 &&
  typeof idea.createdAt === 'string' && Array.isArray(idea.tags) && idea.tags.every(tag => typeof tag === 'string');
}
function isStore(value: unknown): value is Store {
 const store = value as Partial<Store> | null;
 return !!store && typeof store === 'object' && store.version === 1 && Array.isArray(store.ideas) && store.ideas.every(isIdea) &&
  Array.isArray(store.voted) && store.voted.every(id => typeof id === 'string');
}
function load(): Store {
 try { const raw = localStorage.getItem(KEY); if (raw) { const parsed: unknown = JSON.parse(raw); if (isStore(parsed)) return parsed; } } catch {}
 return {version:1, ideas:seed, voted:[]};
}

type AuthState =
 | { status: 'loading' }
 | { status: 'local'; demoUser?: PublicAuthUser }
 | { status: 'authenticated'; source: 'demo' | 'pilot'; session: RecognizedSession; user?: PublicAuthUser };
type AuthModalResult = { ok: true; value: AuthenticatedUser } | { ok: false };

export function App() {
 const [store,setStore] = useState<Store>(load); const [view,setView] = useState<'landing'|'home'|'roadmap'|'creator'>(() => window.location.pathname === '/app' ? 'home' : window.location.pathname === '/creator' ? 'creator' : 'landing');
 const [query,setQuery] = useState(''); const [filter,setFilter] = useState<'Toutes'|Status>('Toutes'); const [modal,setModal] = useState(false);
 const [authOpen,setAuthOpen] = useState(false); const [auth,setAuth] = useState<AuthState>({status:'loading'});
 const [mobile,setMobile] = useState(false); const [toast,setToast] = useState(''); const modalTrigger = useRef<HTMLButtonElement|null>(null);
 const authTrigger = useRef<HTMLButtonElement|null>(null);
 const openLanding = () => { window.history.pushState({}, '', '/'); setView('landing'); setMobile(false); };
 const openSuggestions = () => { window.history.pushState({}, '', '/app'); setView('home'); setMobile(false); };
 const openCreator = () => { window.history.pushState({}, '', '/creator'); setView('creator'); setMobile(false); };
 const openModal = () => { modalTrigger.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null; setModal(true); };
 const openAuth = () => { authTrigger.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null; setAuthOpen(true); };
 const closeModal=()=>{setModal(false);requestAnimationFrame(()=>modalTrigger.current?.focus());};
 const closeAuth=()=>{setAuthOpen(false);requestAnimationFrame(()=>authTrigger.current?.focus());};
 useEffect(() => {
  const onPopState = () => setView(window.location.pathname === '/app' ? 'home' : window.location.pathname === '/creator' ? 'creator' : 'landing');
  window.addEventListener('popstate', onPopState);
  return () => window.removeEventListener('popstate', onPopState);
 }, []);
 useEffect(()=>{try{localStorage.setItem(KEY,JSON.stringify(store));}catch{setToast('Impossible de sauvegarder localement.');}},[store]);
 useEffect(()=>{if(toast){const t=setTimeout(()=>setToast(''),3000);return()=>clearTimeout(t)}},[toast]);
 useEffect(() => {
  if (isDemoModePersisted()) {
   const demo = authenticateDemo('demo@pulseboard.local', 'demo-pulseboard');
   if (demo) setAuth({ status: 'authenticated', source: 'demo', session: { userId: demo.user.id, sessionId: demo.session.id, expiresAt: demo.session.expiresAt }, user: demo.user });
   return;
  }
  const controller = new AbortController();
  fetch(buildAuthUrl('/auth/session'), { credentials: 'include', headers: { Accept: 'application/json' }, signal: controller.signal })
   .then(async response => {
    if (!response.ok) throw new Error('session unavailable');
    const session = parseSessionResponse(await response.json());
    if (!session) throw new Error('invalid session response');
    setAuth({ status: 'authenticated', source: 'pilot', session });
   })
   .catch(error => {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    setAuth({ status: 'local' });
   });
  return () => controller.abort();
 },[]);
 const ideas = useMemo(()=>store.ideas.filter(i=>(filter==='Toutes'||i.status===filter)&&(`${i.title} ${i.description}`.toLowerCase().includes(query.toLowerCase()))).sort((a,b)=>b.votes-a.votes),[store.ideas,filter,query]);
 const vote=(id:string)=>{if(store.voted.includes(id)){setToast('Vous avez déjà voté pour cette suggestion.');return;}setStore({...store,ideas:store.ideas.map(i=>i.id===id?{...i,votes:i.votes+1}:i),voted:[...store.voted,id]});setToast('Merci pour votre vote !');};
 const add=(title:string,description:string)=>{setStore({...store,ideas:[{id:crypto.randomUUID(),title,description,status:'À étudier',votes:0,createdAt:new Date().toISOString(),tags:['Nouvelle idée']},...store.ideas]});closeModal();setToast('Suggestion publiée.');};
 const login = async (email:string,password:string):Promise<AuthModalResult> => {
  const demo = authenticateDemo(email, password);
  if (demo) {
   persistDemoMode();
   setAuth({ status: 'authenticated', source: 'demo', session: { userId: demo.user.id, sessionId: demo.session.id, expiresAt: demo.session.expiresAt }, user: demo.user });
   return { ok:true, value:demo };
  }
  try {
   const response = await fetch(buildAuthUrl('/auth/login'), { method:'POST', credentials:'include', headers:{'Content-Type':'application/json', Accept:'application/json'}, body:JSON.stringify({email,password}) });
   if (!response.ok) throw new Error('login failed');
   const value = parseLoginResponse(await response.json());
   if (!value) throw new Error('invalid login response');
   setAuth({ status:'authenticated', source:'pilot', session:{ userId:value.user.id, sessionId:value.session.id, expiresAt:value.session.expiresAt }, user:value.user });
   return { ok:true, value };
  } catch {
   return { ok:false };
  }
 };
 const logout = async () => {
  try { await fetch(buildAuthUrl('/auth/logout'), { method:'POST', credentials:'include', headers:{Accept:'application/json'} }); }
  catch { /* The local MVP must remain usable when the pilot API is unavailable. */ }
  finally { clearDemoMode(); setAuth({status:'local'}); }
 };
 const authLabel = auth.status === 'authenticated' ? (auth.source === 'demo' ? 'Mode local · compte démo' : 'Session pilote') : auth.status === 'loading' ? 'Vérification…' : 'Mode local';
 const workspaceId = getConfiguredWorkspaceId((import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_WORKSPACE_ID);
 if (view === 'creator') return <CreatorWorkspace onBack={openLanding} openPublic={openSuggestions} />;
 return <div className="app"><header><button className="brand" onClick={openLanding}><span className="brand-mark"><Sparkles size={17}/></span> pulseboard</button><nav className={mobile?'open':''}>{view==='landing'?<><button onClick={()=>document.getElementById('how-it-works')?.scrollIntoView({behavior:'smooth'})}>Comment ça marche</button><button onClick={openSuggestions} className="nav-cta">Voir la démo <ArrowRight size={16}/></button></>:<><button onClick={openSuggestions} className={view==='home'?'active':''}>Suggestions</button><button onClick={()=>{setView('roadmap');setMobile(false)}} className={view==='roadmap'?'active':''}>Roadmap</button><button onClick={openModal} className="nav-cta"><Plus size={16}/> Proposer une idée</button><button onClick={openLanding}>Accueil</button></>}</nav><div className="header-actions"><span className={'auth-badge '+(auth.status==='authenticated'?'connected':auth.status==='loading'?'checking':'local')} role="status" aria-live="polite"><span className="auth-badge-dot"/>{authLabel}</span><button ref={authTrigger} className="pilot-access" onClick={openAuth} aria-haspopup="dialog" aria-expanded={authOpen}><ShieldCheck size={16}/> Accès pilote</button></div><button className="menu" aria-label="Ouvrir le menu" onClick={()=>setMobile(!mobile)}>{mobile?<X/>:<Menu/>}</button></header>
 {view==='landing'?<Landing openDemo={openSuggestions} openAuth={openAuth} openCreator={openCreator}/>:view==='home'?<><section className="hero" id="top"><div className="eyebrow"><span/> La voix de la communauté</div><h1>Construisons <em>ensemble</em><br/>ce qui vient ensuite.</h1><p>Partagez vos idées, votez pour vos préférées et suivez<br className="wide"/> les évolutions qui comptent pour vous.</p><button className="primary" onClick={openModal}>Proposer une idée <ArrowRight size={17}/></button><div className="hero-note"><span><strong>Suggestions locales</strong> · Les membres privés ne sont jamais inventés.</span></div><div className="mode-note"><span className="mode-note-icon"><ShieldCheck size={14}/></span><strong>{authLabel}</strong><span>· Les suggestions et votes restent locaux dans ce MVP.</span></div></section><main><div className="section-head"><div><p className="kicker">LES VOIX COMPTENT</p><h2>Les suggestions de la communauté</h2></div><span className="count">{store.ideas.length} suggestions</span></div><div className="toolbar"><label className="search"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Rechercher une suggestion..." aria-label="Rechercher une suggestion"/></label><div className="filters" role="group" aria-label="Filtrer les suggestions">{(['Toutes',...statuses] as const).map(f=><button className={filter===f?'selected':''} onClick={()=>setFilter(f)} key={f}>{f}{f!=='Toutes'&&<span className={'dot '+colors[f as Status]}/>}</button>)}</div></div>{ideas.length?<div className="grid">{ideas.map(i=><article className="card" key={i.id}><div className="card-top"><span className={'status '+colors[i.status]}><span className="dot"/>{i.status}</span><button className={'vote '+(store.voted.includes(i.id)?'voted':'')} onClick={()=>vote(i.id)} aria-label={`Voter pour ${i.title}`}><ThumbsUp size={16}/><b>{i.votes}</b></button></div><h3>{i.title}</h3><p>{i.description}</p><div className="tags">{i.tags.map(t=><span key={t}>{t}</span>)}</div><div className="card-foot"><span>Proposé par la communauté</span><span className="card-arrow" aria-hidden="true"><ArrowRight size={16}/></span></div></article>)}</div>:<div className="empty"><Lightbulb size={28}/><h3>Aucune suggestion trouvée</h3><p>Essayez un autre terme ou proposez une nouvelle idée.</p><button className="secondary" onClick={openModal}>Proposer une idée</button></div>}</main></>:<Roadmap ideas={store.ideas}/>}<footer><span className="brand"><span className="brand-mark"><Sparkles size={14}/></span> pulseboard</span><span>Un espace pour construire mieux, ensemble.</span><span>Vos données restent dans votre navigateur.</span></footer>{modal&&<IdeaModal close={closeModal} add={add}/>} {authOpen&&<AuthModal close={closeAuth} auth={auth} login={login} logout={logout} workspaceId={workspaceId}/>} {toast&&<div className="toast" role="status"><Check size={17}/>{toast}</div>}</div>;
}
function Landing({openDemo,openAuth,openCreator}:{openDemo:()=>void;openAuth:()=>void;openCreator:()=>void}){return <SaaSDirectory openDemo={openDemo} openAuth={openAuth} openCreator={openCreator}/>}
function Roadmap({ideas}:{ideas:Idea[]}){return <main className="roadmap"><p className="kicker">LA SUITE DU PRODUIT</p><h1>Notre roadmap</h1><p className="lead">Les idées les plus soutenues prennent vie ici. Voici où en sont les projets de la communauté.</p><div className="road-columns">{statuses.map(status=><section key={status}><h2><span className={'dot '+colors[status]}/>{status}<small>{ideas.filter(i=>i.status===status).length}</small></h2>{ideas.filter(i=>i.status===status).map(i=><article className="road-card" key={i.id}><h3>{i.title}</h3><p>{i.description}</p><span><ThumbsUp size={14}/> {i.votes} votes</span></article>)}</section>)}</div></main>}
function IdeaModal({close,add}:{close:()=>void;add:(t:string,d:string)=>void}) {
 const [title,setTitle]=useState(''); const [desc,setDesc]=useState(''); const titleRef=useRef<HTMLInputElement>(null); const modalRef=useRef<HTMLFormElement>(null);
 useEffect(()=>{titleRef.current?.focus(); const onKeyDown=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();close();return;}if(event.key!=='Tab'||!modalRef.current)return;const focusable=Array.from(modalRef.current.querySelectorAll<HTMLElement>('button,input,select,textarea,[tabindex]:not([tabindex="-1"])')).filter(el=>!el.hasAttribute('disabled'));if(!focusable.length)return;const first=focusable[0],last=focusable[focusable.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}};document.addEventListener('keydown',onKeyDown);return()=>document.removeEventListener('keydown',onKeyDown);},[close]);
 const submit=(e:React.FormEvent)=>{e.preventDefault();if(title.trim().length<3)return;add(title.trim(),desc.trim()||'Une idée proposée par la communauté.');};
 return <div className="overlay" role="presentation" onMouseDown={e=>e.target===e.currentTarget&&close()}><form ref={modalRef} className="modal" role="dialog" aria-modal="true" aria-labelledby="idea-modal-title" aria-describedby="idea-modal-description" onSubmit={submit}><button type="button" className="close" aria-label="Fermer" onClick={close}><X/></button><span className="modal-icon" aria-hidden="true"><Lightbulb size={22}/></span><h2 id="idea-modal-title">Proposer une idée</h2><p id="idea-modal-description">Une suggestion claire peut faire avancer toute la communauté.</p><label>Titre de l'idée<input ref={titleRef} required minLength={3} maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Ex. Un raccourci clavier"/></label><label>Description<textarea maxLength={500} value={desc} onChange={e=>setDesc(e.target.value)} placeholder="Décrivez votre idée en quelques mots..." rows={4}/></label><button className="primary" disabled={title.trim().length<3}>Publier la suggestion <ArrowRight size={16}/></button></form></div>;
}
function AuthModal({close,auth,login,logout,workspaceId}:{close:()=>void;auth:AuthState;login:(email:string,password:string)=>Promise<AuthModalResult>;logout:()=>Promise<void>;workspaceId:string|null}) {
 const [email,setEmail]=useState(''); const [password,setPassword]=useState(''); const [state,setState]=useState<'idle'|'loading'|'error'|'success'>('idle'); const [message,setMessage]=useState(''); const emailRef=useRef<HTMLInputElement>(null); const modalRef=useRef<HTMLFormElement>(null);
 useEffect(()=>{emailRef.current?.focus(); const onKeyDown=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();close();return;}if(event.key!=='Tab'||!modalRef.current)return;const focusable=Array.from(modalRef.current.querySelectorAll<HTMLElement>('button,input,select,[tabindex]:not([tabindex="-1"])')).filter(el=>!el.hasAttribute('disabled'));if(!focusable.length)return;const first=focusable[0],last=focusable[focusable.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}};document.addEventListener('keydown',onKeyDown);return()=>document.removeEventListener('keydown',onKeyDown);},[close]);
 const submit=async (event:React.FormEvent)=>{event.preventDefault();const validEmail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());if(!validEmail||password.length===0){setState('error');setMessage('Saisissez une adresse email valide et un mot de passe.');return;}setState('loading');setMessage('Connexion en cours…');const result=await login(email.trim(),password);setPassword('');if(result.ok){setState('success');setMessage('Connexion réussie.');}else{setState('error');setMessage(AUTH_ERROR_MESSAGE);}};
 const authUser=auth.status==='authenticated'?auth.user:undefined;
 return <div className="overlay" role="presentation" onMouseDown={e=>e.target===e.currentTarget&&close()}><form ref={modalRef} className="modal auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" aria-describedby="auth-modal-description" onSubmit={submit} noValidate><button type="button" className="close" aria-label="Fermer" onClick={close}><X/></button><span className="modal-icon auth-icon" aria-hidden="true"><ShieldCheck size={22}/></span><p className="modal-kicker">ACCÈS RESTREINT</p><h2 id="auth-modal-title">Accès pilote</h2><p id="auth-modal-description">Testez la session pilote quand l’API est disponible. Le MVP reste utilisable localement dans tous les cas.</p>{auth.status==='authenticated'?<div className="auth-session"><div className="auth-session-state"><Check size={18}/><strong>{auth.source === 'demo' ? 'Compte démo local actif' : 'Session pilote active'}</strong></div>{authUser?<div className="auth-user"><UserRound size={18}/><div><strong>{authUser.displayName}</strong><span>{authUser.email}</span></div></div>:<div className="auth-user"><UserRound size={18}/><div><strong>Session reconnue</strong><span>Utilisateur pilote : {auth.session.userId}</span></div></div>}<button type="button" className="secondary auth-logout" onClick={async()=>{setState('loading');setMessage('Déconnexion…');await logout();setState('idle');setMessage('Vous êtes revenu en démonstration locale.');}}>Se déconnecter</button>{auth.source !== 'demo' && shouldRenderPrivateWorkspace(auth.status, workspaceId)&&<PrivateWorkspace workspaceId={workspaceId}/>}</div>:<><div className="auth-local-note"><span className="auth-badge-dot"/><strong>{auth.status==='local'?'Démonstration locale':'Vérification de la session…'}</strong><span>{auth.status==='local'?'API pilote indisponible : les idées et votes restent disponibles dans ce navigateur.':'Connexion à l’API en cours.'}</span></div>{auth.status==='local'&&<p className="demo-credentials"><strong>Compte démo local (simulation)</strong><br/>demo@pulseboard.local · demo-pulseboard</p>}<label>Email<input ref={emailRef} type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)} aria-invalid={state==='error'}/></label><label>Mot de passe<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} aria-invalid={state==='error'}/></label>{message&&<p className={'auth-message '+(state==='error'?'error':state==='success'?'success':'')} role={state==='error'?'alert':'status'}>{message}</p>}<button className="primary auth-submit" disabled={state==='loading'}>{state==='loading'?'Connexion…': 'Se connecter'} <ArrowRight size={16}/></button></>}</form></div>;
}
