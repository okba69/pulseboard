import { StrictMode } from 'react';
import { getPersistentRoot } from './bootstrap';
import { App } from './App';

getPersistentRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
