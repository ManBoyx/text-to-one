import type { Notice } from '../document-controller';
import { fr } from '../fr';

export const IMAGE_MAX_BYTES = 15 * 1024 * 1024;

/** Lit une image en adresse « data: » ; null (avec un message) si elle est trop grosse. */
export function lireImage(fichier: File, notify: (notice: Notice) => void): Promise<string | null> {
  if (fichier.size > IMAGE_MAX_BYTES) {
    notify({ kind: 'error', text: fr.notice.imageTooBig });
    return Promise.resolve(null);
  }
  return new Promise((résoudre, rejeter) => {
    const lecteur = new FileReader();
    lecteur.onload = () => résoudre(String(lecteur.result));
    lecteur.onerror = () => rejeter(lecteur.error);
    lecteur.readAsDataURL(fichier);
  });
}

/** Ouvre le sélecteur de fichiers ; null si l'utilisateur annule ou si l'image est refusée. */
export function choisirImage(notify: (notice: Notice) => void): Promise<string | null> {
  return new Promise((résoudre) => {
    const champ = document.createElement('input');
    champ.type = 'file';
    champ.accept = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml';
    champ.hidden = true;
    const finir = (valeur: string | null) => {
      champ.remove();
      résoudre(valeur);
    };
    champ.addEventListener('change', async () => {
      const fichier = champ.files?.[0];
      finir(fichier ? await lireImage(fichier, notify) : null);
    });
    champ.addEventListener('cancel', () => finir(null));
    document.body.append(champ);
    champ.click();
  });
}

/** La taille d'une image, ramenée à une largeur raisonnable. */
export async function tailleDImage(src: string, max = 480): Promise<{ l: number; h: number }> {
  const i = new Image();
  i.src = src;
  await i.decode().catch(() => {});
  const [l, h] = [i.naturalWidth || 200, i.naturalHeight || 150];
  const k = Math.min(1, max / l, max / h);
  return { l: Math.max(24, Math.round(l * k)), h: Math.max(24, Math.round(h * k)) };
}
