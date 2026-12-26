/** Rotina de Avaliações TEST do worker, sem banco e sem iFood. */
import { afterEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ operacao: vi.fn(), consulta: vi.fn() }));
vi.mock('@/lib/db', () => ({ prisma: { parceiroFlow: { findFirst: async () => ({ id: 'parceiro' }) } } }));
vi.mock('@/lib/erp/tenant', () => ({ doParceiro: () => ({ transacao: api.consulta }) }));
vi.mock('@/lib/integracoes/ifood/worker-operacao-review-test', () => ({ processarUmaOperacaoReviewTest: api.operacao }));
import { executarRotinaConsultaPeriodoReviewTest } from '@/lib/integracoes/ifood/worker-consulta-periodo-review-test';

afterEach(() => vi.unstubAllEnvs());

it('a falha de uma operação manual vira aviso e não segura a consulta por período', async () => {
  vi.stubEnv('SERVICO_DA_INTEGRACAO', '1');
  vi.stubEnv('INTEGRACAO_IFOOD_ATIVA', 'true');
  const servico = new AbortController(), aoFalhar = vi.fn();
  api.operacao.mockRejectedValue(new Error('banco indisponível'));
  api.consulta.mockImplementation(async () => { servico.abort(); return null; });
  await executarRotinaConsultaPeriodoReviewTest(servico.signal, aoFalhar);
  expect(api.operacao).toHaveBeenCalledWith('parceiro', expect.objectContaining({ signal: servico.signal }));
  expect(aoFalhar).toHaveBeenCalledTimes(1);
  expect(api.consulta).toHaveBeenCalledTimes(1);
});
