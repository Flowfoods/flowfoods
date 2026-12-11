/**
 * O pedido veio desta mesma origem? Usado pelas rotas que recebem POST do próprio ERP (foto da ficha, preferência da
 * Saúde do cardápio). Sem Origin (cliente que não é navegador) passa: ele não carrega o cookie de ninguém.
 */
export function mesmaOrigem(req: Request): boolean {
  const origem = req.headers.get('origin');
  if (!origem) return true;
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  try {
    return !!host && new URL(origem).host === host;
  } catch {
    return false;
  }
}
