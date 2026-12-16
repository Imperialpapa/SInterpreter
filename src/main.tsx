import { createRoot } from 'react-dom/client';
import { keepLocal } from './local-only';
import { App } from './ui/App';
import './ui/style.css';

keepLocal();
createRoot(document.getElementById('root')!).render(<App />);
// 한 번 열면 인터넷 없이도 열리게 (개발 중에는 쓰지 않는다)
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
