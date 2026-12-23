import type { DocumentController } from '../document-controller';
import { ouvrirFormulaire } from './formulaire';
import { showNotice } from './toast';

/** Demande le mot de passe d'un fichier protégé ; null si l'utilisateur renonce. */
export async function demanderMotDePasse({ nom, refusé }: { nom: string; refusé: boolean }): Promise<string | null> {
  const r = await ouvrirFormulaire({
    titre: refusé ? 'Ce n’est pas le bon mot de passe' : 'Fichier protégé',
    intro: refusé ? 'Vérifie les majuscules et la disposition du clavier, puis réessaie.' : `« ${nom} » ne s’ouvre qu’avec son mot de passe.`,
    champs: [{ id: 'mot', type: 'texte', libellé: 'Mot de passe', masqué: true }],
    valider: 'Ouvrir',
    largeur: 420,
  });
  return r ? String(r.valeurs.mot ?? '') : null;
}

/** Choisit, change ou retire le mot de passe du document ouvert. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function réglerMotDePasse(contrôleur: DocumentController<any>): Promise<void> {
  const { protégé } = contrôleur.state;
  const r = await ouvrirFormulaire({
    titre: protégé ? 'Changer le mot de passe' : 'Protéger par mot de passe',
    intro: 'Le fichier sera chiffré au prochain enregistrement. Garde bien ce mot de passe : sans lui, le document ne peut pas être récupéré.',
    champs: [
      { id: 'mot', type: 'texte', libellé: protégé ? 'Nouveau mot de passe' : 'Mot de passe', masqué: true },
      { id: 'encore', type: 'texte', libellé: 'Le même, une deuxième fois', masqué: true },
    ],
    valider: 'Protéger',
    ...(protégé ? { autre: 'Retirer le mot de passe' } : {}),
    largeur: 460,
    vérifier: (v) => (!v.mot ? 'Écris un mot de passe.' : v.mot !== v.encore ? 'Les deux mots de passe sont différents.' : null),
  });
  if (!r) return;
  contrôleur.définirMotDePasse(r.bouton === 'autre' ? null : String(r.valeurs.mot));
  showNotice({ kind: 'info', text: r.bouton === 'autre' ? 'Mot de passe retiré. Enregistre pour l’appliquer au fichier.' : 'Mot de passe choisi. Enregistre pour protéger le fichier.' });
}
