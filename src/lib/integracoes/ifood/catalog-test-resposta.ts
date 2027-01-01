import { ErroContratoCatalog } from './catalog-listagem';

// Examinar o corpo antes que a projeção de cada rota descarte campos de erro.
// Uma leitura pode listar várias lojas e catálogos. A gestão exige destino único.
export function conferirRespostaCatalogTeste(
  dados: unknown, destino?: { merchantId: string; catalogId: string },
  corresponde: (valor: unknown, esperado: string) => boolean = (a, b) => a === b,
) {
  function recusar(): never {
    throw new ErroContratoCatalog('ESQUEMA', 'Não foi possível confirmar a resposta do catálogo TEST.');
  }
  function visitar(valor: unknown, nivel: number) {
    if (nivel >= 16) recusar();
    if (!valor || typeof valor !== 'object') return;
    if (Array.isArray(valor)) {
      for (const parte of valor) visitar(parte, nivel + 1);
      return;
    }
    const r = valor as Record<string, unknown>;
    if (destino && ((r.merchantId !== undefined && !corresponde(r.merchantId, destino.merchantId)) ||
        (r.catalogId !== undefined && !corresponde(r.catalogId, destino.catalogId)))) recusar();
    if (r.error || r.errorCode || r.error_code || r.failure || r.errorMessage ||
        (r.success !== undefined && r.success !== true) || (r.ok !== undefined && r.ok !== true) ||
        (r.errors != null && (!Array.isArray(r.errors) || r.errors.length > 0)) ||
        (r.status != null && typeof r.status === 'object') ||
        (typeof r.status === 'string' && ['FAILED', 'FAILURE', 'ERROR', 'REJECTED'].includes(r.status.trim().toUpperCase()))) {
      recusar();
    }
    for (const parte of Object.values(r)) {
      if (parte && typeof parte === 'object') visitar(parte, nivel + 1);
    }
  }
  visitar(dados, 0);
}
