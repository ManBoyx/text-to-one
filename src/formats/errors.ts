/** Erreur dont le message est destiné à l'utilisateur, en français. */
export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatError';
  }
}

/** Le fichier demande un mot de passe pour être lu, ou celui qu'on a donné n'est pas le bon. */
export class MotDePasseRequis extends FormatError {}
