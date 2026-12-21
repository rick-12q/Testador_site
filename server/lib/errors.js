/** Erro com status HTTP e mensagem pronta para mostrar na interface. */
export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
