import 'katex/dist/katex.min.css';
import './styles/base.css';
import './styles/sheet.css';
import './styles/pages.css';
import './styles/texte.css';
import './styles/toolbar.css';
import './styles/find.css';
import './styles/dialog.css';
import './styles/home.css';
import './styles/tableur.css';
import './styles/presentation.css';
import './styles/suite.css';
import { Shell } from './shell';
import { applyStoredTheme } from './ui/theme';

applyStoredTheme();
const hôte = document.getElementById('app');
if (!hôte) throw new Error("L'élément #app est introuvable.");
void new Shell(hôte, window.tto).start();
