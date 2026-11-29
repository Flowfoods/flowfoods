import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ehAppIfoodDeTeste, type appPorId } from '../core/apps';
import { segredoCombinaComAmbiente } from '../core/campos';
import { ErroDeCofre, exigirConfiguracao, integracaoIfoodAtiva } from '../core/cofre';
import { ErroDeAutenticacao, ServicoDeToken, type ArmazemDeToken } from './auth';
import { conferirItemFlat, conferirPresencaVendavel, statusCatalog } from './catalog-item';
import {
  chamadaDaListagemCatalog, chamadaDaListagemCategoriasCatalog, conferirCategoriaDoItem,
  conferirGrupoCatalog, ErroContratoCatalog, segmentoCatalog,
} from './catalog-listagem';
import { criarClienteIfood, type ChamadaIfood } from './http';
import { CAMINHO_DAS_LOJAS } from './leitura-test';
import { Limitador } from './limitador';
import type { Transporte } from './transporte';

const uuid = z.guid().transform(id => id.toLowerCase());
const argumentos = z.strictObject({
  '--app-id': z.string().regex(/^[A-Za-z0-9_-]{1,60}$/), '--loja': uuid,
  '--catalogo': segmentoCatalog, '--item': uuid, '--contexto': z.literal('DEFAULT').default('DEFAULT'),
});

function lerArgumentos(args: readonly string[]) {
  if (args.length !== 8 && args.length !== 10) return null;
  const valores = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    if (valores.has(args[i])) return null;
    valores.set(args[i], args[i + 1]);
  }
  const leitura = argumentos.safeParse(Object.fromEntries(valores));
  return leitura.success ? leitura.data : null;
}

type Passo = 'lojas' | 'catalogos' | 'item' | 'categorias' | 'vendaveis';
type Registro = { estado: 'nao-consultado' | 'conferido' | 'acesso-negado' | 'erro-contrato' | 'indisponivel'; http: number | null };
type Status = z.infer<typeof statusCatalog>;
type Evidencia = {
  ambiente: 'TEST'; contexto: 'DEFAULT'; quando: string; consultaSha256: string; resultado: 'vendavel-confirmado' | 'inconclusiva';
  passos: Record<Passo, Registro>;
  observado: {
    statusCatalogo?: Status; statusItem?: Status; statusContexto?: Status; statusCategoria?: Status;
    listagem?: 'presente' | 'ausente'; preco?: number | null;
  };
};

interface Dependencias {
  env: Readonly<Record<string, string | undefined>>;
  buscarApp: typeof appPorId;
  armazem: ArmazemDeToken;
  transporte: Transporte;
  agora?: () => number;
}

class LeituraInterrompida extends Error {}
const recusar = (motivo: string) => ({ codigo: 2 as const, motivo });
const pendente = (): Registro => ({ estado: 'nao-consultado', http: null });

export async function executarConferenciaCatalogItemTest(args: readonly string[], d: Dependencias) {
  const consulta = lerArgumentos(args);
  if (!consulta) return recusar('argumentos-invalidos');
  const { '--app-id': appId, '--loja': merchantId, '--catalogo': catalogId, '--item': itemId } = consulta;
  if (d.env.SERVICO_DA_INTEGRACAO !== '1') return recusar('fora-do-worker');
  if (!integracaoIfoodAtiva(d.env)) return recusar('integracao-desligada');
  const app = await d.buscarApp(appId);
  if (!app || app.id !== appId || !ehAppIfoodDeTeste(app)) return recusar('app-test-nao-confirmado');
  if (!app.modulos.includes('MERCHANT')) return recusar('merchant-nao-cadastrado');
  if (!segredoCombinaComAmbiente('TEST', app.nomeDoSegredo)) return recusar('segredo-fora-do-teste');
  try {
    exigirConfiguracao([app.nomeDoSegredo], d.env);
  } catch (erro) {
    if (erro instanceof ErroDeCofre) return recusar('cofre-incompleto');
    throw erro;
  }

  const evidencia: Evidencia = {
    ambiente: 'TEST', contexto: 'DEFAULT', quando: new Date((d.agora ?? Date.now)()).toISOString(), resultado: 'inconclusiva',
    consultaSha256: createHash('sha256').update(JSON.stringify([appId, merchantId, catalogId, itemId, 'DEFAULT'])).digest('hex'),
    passos: { lojas: pendente(), catalogos: pendente(), item: pendente(), categorias: pendente(), vendaveis: pendente() },
    observado: {},
  };
  let credencial: string | undefined;
  let recusaHttp: number | null = null;
  let httpDoGet: number | null = null;
  const transporte: Transporte = async pedido => {
    // A autorização da loja vale para o Bearer que respondeu /merchants.
    if (recusaHttp !== null || (credencial && pedido.cabecalhos.Authorization !== credencial)) {
      throw new ErroDeAutenticacao('A conferência precisa de uma nova prova da loja.');
    }
    if (pedido.metodo === 'GET') credencial ??= pedido.cabecalhos.Authorization;
    const resposta = await d.transporte(pedido);
    if (pedido.metodo === 'GET') httpDoGet = resposta.status;
    if (resposta.status === 401 || resposta.status === 403) recusaHttp = resposta.status;
    return resposta;
  };
  const limitador = new Limitador(d.agora);
  const tokens = new ServicoDeToken({ armazem: d.armazem, transporte, limitador, env: d.env, relogio: d.agora,
    dormir: async () => { throw new ErroDeAutenticacao('A autenticação TEST ficou inconclusiva.'); },
  });
  const cliente = criarClienteIfood({ app: { id: appId, ambiente: 'TEST', clientId: app.clientId,
    nomeDoSegredo: app.nomeDoSegredo, homologacao: app.estadoHomologacao },
    tokens, transporte, limitador, env: d.env, relogio: d.agora, maxTentativas: 1,
  });

  async function conferir<T>(nome: Passo, chamada: ChamadaIfood, ler: (dados: unknown) => T) {
    httpDoGet = null;
    const resposta = await cliente.chamar(chamada).catch((erro: unknown) => {
      if (erro instanceof ErroDeAutenticacao) return null;
      throw erro;
    });
    const http = httpDoGet;
    if (!resposta?.ok || http !== 200) {
      const estado = recusaHttp !== null ? 'acesso-negado' : http === 200 ? 'erro-contrato' : 'indisponivel';
      evidencia.passos[nome] = { http, estado };
      throw new LeituraInterrompida();
    }
    try {
      const valor = ler(resposta.dados);
      evidencia.passos[nome] = { http, estado: 'conferido' };
      return valor;
    } catch (erro) {
      if (!(erro instanceof z.ZodError || erro instanceof ErroContratoCatalog)) throw erro;
      evidencia.passos[nome] = { http, estado: 'erro-contrato' };
      throw new LeituraInterrompida();
    }
  }

  try {
    await conferir('lojas', { metodo: 'GET', familia: 'merchant', caminho: CAMINHO_DAS_LOJAS }, dados => {
      const lojas = z.array(z.object({ id: uuid })).parse(dados);
      if (lojas.filter(loja => loja.id === merchantId).length !== 1) throw new ErroContratoCatalog('ESQUEMA', 'Loja não confirmada.');
    });
    const loja = { merchantId };
    const catalogo = { merchantId, catalogId };
    const chamada = chamadaDaListagemCatalog(loja);
    const grupo = await conferir('catalogos', chamada, dados => {
      const selecionado = conferirGrupoCatalog(catalogo, dados);
      evidencia.observado.statusCatalogo = statusCatalog.parse(selecionado.status);
      return selecionado.groupId;
    });
    const caminhoDoItem = `/catalog/v2.0/merchants/${merchantId}/items/${itemId}/flat`;
    const item = await conferir('item', { metodo: 'GET', familia: 'catalog', caminho: caminhoDoItem },
      dados => conferirItemFlat(merchantId, itemId, dados));
    evidencia.observado.statusItem = item.status;
    evidencia.observado.statusContexto = item.contexto.status;
    evidencia.observado.statusCategoria = await conferir('categorias', chamadaDaListagemCategoriasCatalog(catalogo),
      dados => statusCatalog.parse(conferirCategoriaDoItem(catalogo, item.categoryId, dados)));
    const venda = await conferir('vendaveis', { metodo: 'GET', familia: 'catalog', caminho: `${chamada.caminho}/${grupo}/sellableItems` },
      dados => conferirPresencaVendavel(merchantId, item, dados));
    Object.assign(evidencia.observado, venda);
    if (venda.listagem === 'presente' && evidencia.observado.statusCatalogo === 'AVAILABLE'
      && evidencia.observado.statusCategoria === 'AVAILABLE' && item.contexto.status === 'AVAILABLE' && item.status === 'AVAILABLE') {
      evidencia.resultado = 'vendavel-confirmado';
    }
  } catch (erro) {
    if (!(erro instanceof LeituraInterrompida)) throw erro;
  }
  return { codigo: evidencia.resultado === 'vendavel-confirmado' ? 0 as const : 1 as const, evidencia };
}
