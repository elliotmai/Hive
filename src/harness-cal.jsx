import { createRoot } from 'react-dom/client';
import './index.css';
import './styles/tokens.css';
import './styles/hive.css';
import { Calendar } from './hive/Calendar';
createRoot(document.getElementById('root')).render(<div className="calendar-view"><Calendar onHome={() => {}} signedIn loginEmail="eli@example.com" /></div>);
