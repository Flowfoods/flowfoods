import { z } from 'zod';
import { type AppDeIntegracao, ehAppIfoodDeTeste } from '../core/apps';
import { segredoCombinaComAmbiente } from '../core/campos';
import { exigirConfiguracao } from '../core/cofre';
import { ErroDeAutenticacao, ServicoDeToken, type ArmazemDeToken } from './auth';
import { criarClienteIfood } from './http';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { Limitador } from './limitador';
import type { Transporte } from './transporte';

export interface DependenciasMerchantTest {
  env: Readonly<Record<string, string | undefined>>;
  transporte: Transporte;
  armazem: ArmazemDeToken;
  buscarApp: (appId: string) => Promise<AppDeIntegracao | null>;
  repetirTokenAposLimite?: boolean;
}

const uuid = z.guid().transform(id => id.toLowerCase());
const lojasAutorizadas = z.array(z.object({ id: uuid }));
const TAMANHO_PAGINA = 100;
const LIMITE_PAGINAS = 10;

/** A autorização de uma loja só vale para a credencial que respondeu ao GET Merchant. */
export async function confirmarMerchantTest(
  alvo: { appId: string; ambiente: 'TEST'; merchantId: string }, d: DependenciasMerchantTest,
  paginacao: 'padrao' | 'ate-encontrar' = 'padrao',
) {
  const merchant = uuid.safeParse(alvo.merchantId);
  if (alvo.ambiente !== 'TEST' || !merchant.success) return { falha: { codigo: 2, motivo: 'origem-invalida' } } as const;
  const app = await d.buscarApp(alvo.appId);
  if (!app || app.id !== alvo.appId || !ehAppIfoodDeTeste(app) || !app.modulos.includes('MERCHANT') ||
      !segredoCombinaComAmbiente('TEST', app.nomeDoSegredo)) {
    return { falha: { codigo: 2, motivo: 'origem-invalida' } } as const;
  }
  exigirConfiguracao([app.nomeDoSegredo], d.env);

  let credencial: string | undefined;
  const transporte: Transporte = pedido => {
    if (credencial && pedido.cabecalhos.Authorization !== credencial) {
      throw new ErroDeAutenticacao('A autorização da loja precisa ser conferida novamente.');
    }
    if (pedido.metodo === 'GET') credencial ??= pedido.cabecalhos.Authorization;
    return d.transporte(pedido);
  };
  const limitador = new Limitador();
  const tokens = new ServicoDeToken({
    armazem: d.armazem, transporte, limitador, env: d.env, repetirAposLimite: d.repetirTokenAposLimite,
  });
  const cliente = criarClienteIfood({
    app: { ...app, homologacao: app.estadoHomologacao }, tokens, transporte, limitador, env: d.env, maxTentativas: 1,
  });
  const paginar = paginacao === 'ate-encontrar';
  const idsAnteriores = new Set<string>();
  for (let pagina = 1; pagina <= (paginar ? LIMITE_PAGINAS : 1); pagina++) {
    const lojas = await cliente.chamar({ metodo: 'GET', familia: 'merchant', caminho: CAMINHO_DAS_LOJAS,
      ...(paginar && { consulta: { page: String(pagina), size: String(TAMANHO_PAGINA) } }) });
    if (!lojas.ok || lojas.status !== 200) return { falha: { codigo: 1, motivo: 'consulta-merchant', http: lojas.status } } as const;
    const lista = lojasAutorizadas.safeParse(lojas.dados);
    if (!lista.success) break;
    if (paginar) {
      if (lista.data.length > TAMANHO_PAGINA || lista.data.some(loja => idsAnteriores.has(loja.id))) break;
      for (const loja of lista.data) idsAnteriores.add(loja.id);
    }
    const ocorrencias = lista.data.filter(loja => loja.id === merchant.data).length;
    if (ocorrencias === 1) return { cliente } as const;
    if (ocorrencias > 1 || lista.data.length < TAMANHO_PAGINA) break;
  }
  return { falha: { codigo: 1, motivo: 'merchant-nao-confirmado' } } as const;
}
