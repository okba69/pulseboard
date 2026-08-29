import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Building2, CheckCircle2, Filter, Search, Sparkles } from 'lucide-react';
import './directory.css';
import { PublicSaaSWorkspace } from './PublicSaaSWorkspace';

type SaaSDirectoryProps = { openDemo: () => void; openAuth: () => void; openCreator: () => void };

export type SaaSCard = {
  name: string;
  category: string;
  description: string;
  progress: string;
  updates: number;
  accent: string;
};

export const saasExamples: SaaSCard[] = [
  { name: 'Flowdesk', category: 'Productivité', description: 'Le cockpit simple pour organiser les opérations d’une équipe en croissance.', progress: '4 nouveautés livrées', updates: 12, accent: 'violet' },
  { name: 'NovaHR', category: 'Équipe', description: 'Un espace humain pour accompagner les équipes, de l’arrivée aux rituels.', progress: '3 nouveautés livrées', updates: 9, accent: 'coral' },
  { name: 'Ledgerly', category: 'Finance', description: 'Rendre les décisions financières lisibles pour les petites entreprises.', progress: '2 nouveautés livrées', updates: 7, accent: 'green' },
  { name: 'Supportive', category: 'Support', description: 'Centraliser les demandes clients et transformer chaque retour en action.', progress: '5 nouveautés livrées', updates: 15, accent: 'blue' },
];

const categories = ['Tous', ...Array.from(new Set(saasExamples.map((item) => item.category)))];

export function slugifySaaS(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function findSaaSBySlug(slug: string | null): SaaSCard | null {
  if (!slug || slug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  return saasExamples.find((item) => slugifySaaS(item.name) === slug) ?? null;
}

function publicSlugFromLocation(): string | null {
  const match = window.location.pathname.match(/^\/s\/([^/]+)\/?$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function SaaSDirectory({ openDemo, openAuth, openCreator }: SaaSDirectoryProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Tous');
  const [selectedSaaS, setSelectedSaaS] = useState<SaaSCard | null>(() => findSaaSBySlug(publicSlugFromLocation()));
  useEffect(() => {
    if (window.location.pathname.startsWith('/s/') && !findSaaSBySlug(publicSlugFromLocation())) {
      window.history.replaceState({}, '', '/');
    }
    const onPopState = () => setSelectedSaaS(findSaaSBySlug(publicSlugFromLocation()));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const openPublicWorkspace = (saas: SaaSCard) => {
    window.history.pushState({}, '', `/s/${slugifySaaS(saas.name)}`);
    setSelectedSaaS(saas);
  };
  const backToDirectory = () => {
    window.history.pushState({}, '', '/');
    setSelectedSaaS(null);
  };
  const visibleSaas = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return saasExamples.filter((item) => {
      const matchesCategory = category === 'Tous' || item.category === category;
      const matchesQuery = !normalized || `${item.name} ${item.category} ${item.description}`.toLowerCase().includes(normalized);
      return matchesCategory && matchesQuery;
    });
  }, [category, query]);

  if (selectedSaaS) return <PublicSaaSWorkspace saas={selectedSaaS} onBack={backToDirectory} openDemo={openDemo} />;

  return (
    <main className="directory-page">
      <section className="directory-hero">
        <div className="directory-hero-copy">
          <span className="directory-eyebrow"><Sparkles size={14} /> LA PLATEFORME DES SAAS QUI ÉCOUTENT</span>
          <h1>Les produits qui avancent<br /><em>avec leur communauté.</em></h1>
          <p>Découvrez les SaaS qui partagent leurs idées, leurs choix et leurs prochaines avancées avec les personnes qui les utilisent.</p>
          <div className="directory-actions">
            <button className="primary" onClick={() => setSelectedSaaS(saasExamples[0])}>Voir un espace démo <ArrowRight size={17} /></button>
            <button className="directory-secondary-action" onClick={openCreator}><Building2 size={16} /> Créer l’espace de mon SaaS</button>
          </div>
        </div>
        <div className="directory-hero-card" aria-label="Aperçu d'une avancée SaaS">
          <span className="directory-card-label">EN CE MOMENT</span>
          <div className="directory-mini-brand"><span>F</span><strong>Flowdesk</strong><small>Productivité</small></div>
          <h2>Une roadmap visible, des retours qui comptent.</h2>
          <div className="directory-progress"><span style={{ width: '72%' }} /></div>
          <div className="directory-progress-meta"><span>12 avancées partagées</span><strong>72%</strong></div>
        </div>
      </section>

      <section className="directory-catalogue" aria-labelledby="directory-title">
        <div className="directory-section-heading">
          <div><span className="directory-kicker">L’ANNUAIRE</span><h2 id="directory-title">Les SaaS à découvrir</h2></div>
          <span className="directory-demo-note"><span className="directory-demo-dot" /> Exemples de démonstration locale</span>
        </div>
        <div className="directory-toolbar">
          <label className="directory-search"><Search size={18} /><span className="sr-only">Rechercher un SaaS</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un SaaS..." /></label>
          <div className="directory-filters" role="group" aria-label="Filtrer les SaaS"><Filter size={15} />{categories.map((item) => <button key={item} className={category === item ? 'selected' : ''} onClick={() => setCategory(item)}>{item}</button>)}</div>
        </div>
        {visibleSaas.length ? <div className="directory-grid">{visibleSaas.map((item) => <article className="directory-saas-card" key={item.name}><div className={`directory-saas-mark ${item.accent}`}>{item.name[0]}</div><div className="directory-saas-content"><div className="directory-saas-top"><span>{item.category}</span><small><CheckCircle2 size={13} /> actif</small></div><h3>{item.name}</h3><p>{item.description}</p><div className="directory-saas-foot"><span>{item.progress}</span><span>{item.updates} retours</span></div><button className="directory-open-button" onClick={() => openPublicWorkspace(item)}>Voir l’espace public <ArrowRight size={14} /></button></div></article>)}</div> : <div className="directory-empty"><Search size={22} /><h3>Aucun SaaS trouvé</h3><p>Essaie une autre recherche ou retire le filtre.</p><button className="directory-reset" onClick={() => { setQuery(''); setCategory('Tous'); }}>Réinitialiser</button></div>}
      </section>

      <section className="directory-how" id="how-it-works"><span className="directory-kicker">LE PRINCIPE</span><h2>Un lien simple entre les produits<br /><em>et les personnes qui les font vivre.</em></h2><div className="directory-how-grid"><div><strong>01</strong><h3>Une entreprise crée son espace</h3><p>Elle présente son SaaS, choisit sa roadmap et partage un lien unique à sa communauté.</p></div><div><strong>02</strong><h3>La communauté participe</h3><p>Les utilisateurs découvrent les idées, proposent des retours et suivent ce qui avance.</p></div><div><strong>03</strong><h3>Les avancées deviennent visibles</h3><p>Les nouveautés livrées et les roadmaps actives rendent les progrès faciles à comprendre.</p></div></div></section>
    </main>
  );
}
