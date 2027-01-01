import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './pwa';
import './index.css';
import './styles/tokens.css';
import './styles/board-tokens.css';
import './styles/board.css';
import './styles/hive.css';
import './styles/desk.css';
import './styles/settings.css';
import './styles/patchbay.css';
import './styles/timers.css';
import './styles/world.css';
import App from './App.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
