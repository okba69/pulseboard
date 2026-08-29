import { ArrowLeft, ArrowRight, CheckCircle2, Copy, Lightbulb, Rocket, Sparkles, Users } from 'lucide-react';
import type { MouseEvent } from 'react';
import { slugifySaaS, type SaaSCard } from './SaaSDirectory';
import './public-workspace.css';

type PublicSaaSWorkspaceProps = { saas: SaaSCard; onBack: () => void; openDemo: () => void };

const roadmapColumns = [
  { label: 'Terminé', tone: 'done', items: ['Premiers retours centralisés', 'Tableau de suivi partagé'] },
  { label: 'En cours', tone: 'progress', items: ['Vue équipe améliorée'] },
  { label: 'À venir', tone: 'next', items: ['Automatiser les relances'] },
];

const communityIdeas = [
  { title: 'Une vue plus simple sur mobile', status: 'En cours', votes: 38 },
  { title: 'Partager une mise à jour avec son équipe', status: 'Terminé', votes: 27 },
  { title: 'Recevoir un résumé des nouveautés', status: 'À étudier', votes: 19 },
];

export function PublicSaaSWorkspace({ saas, onBack, openDemo }: PublicSaaSWorkspaceProps) {
  const publicPath = `/s/${slugifySaaS(saas.name)}`;
  const copyLink = async (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.dataset.copied = 'true';
    try { await navigator.clipboard?.writeText(`${window.location.origin}${publicPath}`); } catch { /* Local preview may not expose clipboard permissions. */ }
  };

  return (
    <main className="public-workspace-page">
      <button className="public-workspace-back" onClick={onBack} aria-label="Retourner à l’annuaire des SaaS"><ArrowLeft size={15} /> Retour à l’annuaire</button>
      <div className="public-workspace-demo-banner"><Sparkles size={14} /> ESPACE PUBLIC DE DÉMONSTRATION <span>Les données présentées sont locales à PulseBoard.</span></div>
      <section className="public-workspace-header">
        <div className="public-workspace-identity"><div className={`public-workspace-mark ${saas.accent}`}>{saas.name[0]}</div><div><span className="public-workspace-category">{saas.category}</span><h1>{saas.name}</h1><p>{saas.description}</p></div></div>
        <div className="public-workspace-status"><span><CheckCircle2 size={15} /> Espace actif</span><small>Ouvert à la communauté</small></div>
      </section>
      <section className="public-workspace-share"><div><span className="public-workspace-kicker">LIEN COMMUNAUTAIRE</span><strong>Partagez cet espace à vos utilisateurs</strong><p>Un lien simple pour recueillir les idées et rendre les avancées visibles.</p></div><div className="public-workspace-link"><code>{publicPath}</code><button onClick={copyLink}><Copy size={14} /> <span>Copier</span></button></div></section>
      <section className="public-workspace-stats" aria-label="Résumé de l’espace public"><div><strong>{saas.updates}</strong><span>retours partagés</span></div><div><strong>4</strong><span>nouveautés livrées</span></div><div><strong>72%</strong><span>progression locale</span></div><div><strong><Users size={17} /></strong><span>communauté active</span></div></section>
      <div className="public-workspace-grid"><section className="public-workspace-panel public-workspace-ideas"><div className="public-workspace-panel-heading"><div><span className="public-workspace-kicker">LA COMMUNAUTÉ</span><h2>Ce que les utilisateurs font avancer</h2></div><button className="public-workspace-text-button" onClick={openDemo}>Voir toutes les suggestions <ArrowRight size={14} /></button></div>{communityIdeas.map((idea) => <article className="public-workspace-idea" key={idea.title}><div><h3>{idea.title}</h3><span>{idea.status}</span></div><strong><Lightbulb size={14} /> {idea.votes}</strong></article>)}</section><section className="public-workspace-panel public-workspace-updates"><div className="public-workspace-panel-heading"><div><span className="public-workspace-kicker">LES DERNIÈRES AVANCÉES</span><h2>Ce qui a changé récemment</h2></div><Rocket size={19} /></div><ul><li><span>Cette semaine</span><strong>Le tableau d’équipe est disponible</strong></li><li><span>La semaine dernière</span><strong>Les premiers retours ont été regroupés</strong></li><li><span>Il y a 2 semaines</span><strong>La roadmap publique a été ouverte</strong></li></ul></section></div>
      <section className="public-workspace-roadmap"><div className="public-workspace-panel-heading"><div><span className="public-workspace-kicker">LA ROADMAP</span><h2>Où en est le produit ?</h2></div><span className="public-workspace-local-label">Aperçu local</span></div><div className="public-roadmap-columns">{roadmapColumns.map((column) => <div className={`public-roadmap-column ${column.tone}`} key={column.label}><h3><span />{column.label}<small>{column.items.length}</small></h3>{column.items.map((item) => <article key={item}><strong>{item}</strong><span>Avancée partagée</span></article>)}</div>)}</div></section>
      <div className="public-workspace-bottom-cta"><div><strong>Une idée pour {saas.name} ?</strong><span>La communauté peut proposer la prochaine amélioration.</span></div><button className="primary" onClick={openDemo}>Proposer une idée <ArrowRight size={16} /></button></div>
    </main>
  );
}
