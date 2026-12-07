import '@/style.css';

import './spike.css';
import { mountSpike } from './app';

const root = document.querySelector<HTMLDivElement>('#app');
if (root)
  mountSpike(root, window.location.search);
