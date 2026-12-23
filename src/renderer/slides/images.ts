import type { Notice } from '../document-controller';
import { IMAGE_MAX_BYTES, lireEnAdresse } from '../editor/create-editor';
import { fr } from '../fr';

const TYPES = /^image\/(png|jpeg|gif|webp|bmp|svg\+xml)$/;

export const fichiersImage = (liste: Iterable<File> | null | undefined): File[] => [...(liste ?? [])].filter((f) => TYPES.test(f.type));

export async function lireImage(fichier: File, notifier: (n: Notice) => void): Promise<string | null> {
  if (fichier.size > IMAGE_MAX_BYTES) { notifier({ kind: 'error', text: fr.notice.imageTooBig }); return null; }
  return lireEnAdresse(fichier);
}

/** Laisse choisir une image sur le disque ; null si l'on renonce ou si elle est trop lourde. */
export function choisirImage(notifier: (n: Notice) => void): Promise<string | null> {
  return choisirImages(notifier, false).then((l) => l[0] ?? null);
}
export function choisirImages(notifier: (n: Notice) => void, plusieurs = true): Promise<string[]> {
  return new Promise((résoudre) => {
    const champ = document.createElement('input');
    champ.type = 'file';
    champ.multiple = plusieurs;
    champ.accept = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml';
    champ.hidden = true;
    const finir = (liste: string[]): void => { champ.remove(); résoudre(liste); };
    champ.addEventListener('change', async () => finir((await Promise.all([...(champ.files ?? [])].map((f) => lireImage(f, notifier)))).filter((x): x is string => !!x)));
    champ.addEventListener('cancel', () => finir([]));
    document.body.append(champ);
    champ.click();
  });
}

export function tailleNaturelle(adresse: string): Promise<{ w: number; h: number }> {
  return new Promise((résoudre) => {
    const image = new Image();
    image.onload = () => résoudre({ w: image.naturalWidth || 300, h: image.naturalHeight || 200 });
    image.onerror = () => résoudre({ w: 300, h: 200 });
    image.src = adresse;
  });
}
