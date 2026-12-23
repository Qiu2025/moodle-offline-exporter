import { t, translatePage } from './i18n.js';

translatePage(); document.title = `${t('help')} · ${t('appName')}`;
const forget = document.getElementById('forget');
forget.disabled = !localStorage.history;
forget.onclick = () => { localStorage.removeItem('history'); forget.disabled = true; forget.textContent = t('forgotten'); };
