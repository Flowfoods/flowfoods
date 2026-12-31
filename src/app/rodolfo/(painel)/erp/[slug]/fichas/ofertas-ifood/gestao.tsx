import { Aviso, Painel, Selo } from '@/components/erp/ui/superficies';
import type { ContextoDoParceiro } from '@/lib/erp/contexto-base';
import { ErroDeRelatorio } from '@/lib/erp/tenant';
import { formatarDinheiro } from '@/lib/erp/unidades';
import { lerGestaoCatalogTeste } from '@/lib/integracoes/core/gestao-catalog-test';
import { etapasCatalog } from '@/lib/integracoes/ifood/catalog-test-plano';
import { solicitarEtapaCatalogo } from './acoes-gestao';
import { AtualizarAndamento } from './atualizar-andamento';
import { FormularioGestao } from './formulario-gestao';
import { PainelOficial } from './painel-oficial';
import { EnsaioDoCatalogo } from './ensaio-catalogo';

const formato = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium',
});
const estados = new Map([
  ['PENDENTE', 'Na fila'], ['EM_EXECUCAO', 'Em andamento'], ['CONFIRMADO', 'Confirmada'],
  ['INCERTO', 'Sem confirmação'], ['FALHA', 'Falha'],
]);
type Gestao = NonNullable<Awaited<ReturnType<typeof lerGestaoCatalogTeste>>>;

function Historico({ linhas }: { linhas: Gestao['historico'] }) {
  if (!linhas.length) return null;
  return <div className="space-y-2 border-t border-linha pt-4">
    <h3 className="font-semibold">Histórico do catálogo · horário de Brasília</h3>
    <ol className="divide-y divide-linha">
      {linhas.map((l, i) => <li key={`${l.etapa}/${i}`} className="space-y-1 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{l.etapa}. {l.conferencia
            ? (l.etapa === 7 ? 'Conferência da pausa do item simples por leitura'
              : l.etapa === 6 ? 'Conferência da pausa do Queijo por leitura'
              : l.etapa === 4 ? (l.reconferencia ? 'Reconferência dos preços por contexto' : 'Conferência do preço por leitura')
              : l.reconferencia ? 'Nova conferência do item e da foto'
              : l.etapa === 2 ? 'Conferência por leitura do item simples' : 'Conferência por leitura')
            : etapasCatalog[l.etapa - 1]?.[1]}
            {!l.conferencia && l.etapa === 1 && linhas[1]?.etapa === 1 && ` · ${i + 1}ª tentativa`}</span>
          <Selo tom={l.estado === 'CONFIRMADO' ? 'ok' : l.estado === 'FALHA' || l.estado === 'INCERTO' ? 'alerta' : 'neutro'}>
            {estados.get(l.estado) ?? 'A conferir'}
          </Selo>
        </div>
        {l.mensagem && <p>{l.mensagem}</p>}
        <p className="text-[13px] text-suave">
          Solicitada em <time dateTime={l.solicitadoEm.toISOString()}>{formato.format(l.solicitadoEm)}</time>
          {l.concluidoEm && <> · Concluída em <time dateTime={l.concluidoEm.toISOString()}>{formato.format(l.concluidoEm)}</time></>}
          {l.duracaoMs !== null && <> · {l.duracaoMs.toLocaleString('pt-BR')} ms</>}
          {l.http.length > 0 && <> · HTTP {l.http.join(', ')}</>}
        </p>
      </li>)}
    </ol>
  </div>;
}

const preco = (valor: number | null) => valor === null ? 'preço não informado' : formatarDinheiro(valor);

export async function GestaoCatalogo({ ctx, ofertaId }: { ctx: ContextoDoParceiro; ofertaId: string }) {
  let dados;
  try {
    dados = await lerGestaoCatalogTeste(ctx, ofertaId);
  } catch (erro) {
    if (!(erro instanceof ErroDeRelatorio)) throw erro;
    return <Aviso titulo="Não foi possível consultar a gestão do catálogo TEST."><AtualizarAndamento /></Aviso>;
  }
  if (!dados) return null;
  const { historico, loja, merchantFinal, categoria, simples, composto, precoSimples, precoComposto, precoQueijo } = dados;
  const falhaInicial = historico[0]?.etapa === 1 && historico[0].estado === 'FALHA';
  const retomada = dados.retomada === true && falhaInicial && historico.length === 1 && !!categoria;
  const segunda = falhaInicial && historico[1]?.etapa === 1;
  const incerta = segunda && historico[1].estado === 'INCERTO';
  const conferencia = dados.conferencia === true && incerta && historico.length === 2 && !!categoria;
  // Os dois envios e a conferência continuam visíveis, mas juntos contam uma única etapa.
  const lida = incerta && historico[2]?.etapa === 1 && historico[2].conferencia === true;
  const itemIncerto = lida && historico[2].estado === 'CONFIRMADO' && historico[3]?.etapa === 2 &&
    !historico[3].conferencia && historico[3].estado === 'INCERTO';
  const conferenciaSimples = dados.conferenciaSimples === true && itemIncerto && historico.length === 4 && !!categoria;
  const itemLido = itemIncerto && historico[4]?.etapa === 2 && historico[4].conferencia === true;
  const falhaLeitura = itemLido && !historico[4].reconferencia && historico[4].estado === 'FALHA' &&
    historico[4].http.length === 5 && historico[4].http.every(h => h === 200);
  const reconferencia = dados.reconferenciaSimples === true && falhaLeitura && historico.length === 5 && !!categoria;
  const segundaLeitura = falhaLeitura && historico[5]?.etapa === 2 && historico[5].conferencia && historico[5].reconferencia;
  // O recibo do cadastro e as leituras são exibidos integralmente. Só a última leitura pode liberar a etapa 3.
  const cadastro = conferenciaSimples || itemLido ? [historico[2], ...historico.slice(reconferencia || segundaLeitura ? 5 : 4)]
    : historico.slice(conferencia || lida ? 2 : retomada || segunda ? 1 : 0);
  const mudanca = cadastro[3];
  const incertoPreco = segundaLeitura && cadastro[2]?.etapa === 3 && cadastro[2].estado === 'CONFIRMADO' &&
    mudanca?.etapa === 4 && !mudanca.conferencia && mudanca.estado === 'INCERTO' &&
    mudanca.duracaoMs === null && mudanca.http.length === 8 && mudanca.http.every(h => h === 200);
  const alvoPreco = incertoPreco && !!categoria && !!composto && !!precoComposto &&
    !!dados.precoParaConferir && dados.precoParaConferir !== precoComposto;
  const conferenciaPreco = dados.conferenciaPreco === true && alvoPreco && cadastro.length === 4;
  const consulta = cadastro[4];
  const precoLido = incertoPreco && consulta?.etapa === 4 && consulta.conferencia && !consulta.reconferencia;
  const divergente = precoLido && consulta.estado === 'FALHA' && consulta.http.length === 6 &&
    consulta.http.every(h => h === 200) && consulta.duracaoMs === null;
  const reconferenciaPreco = dados.reconferenciaPreco === true && alvoPreco && divergente && cadastro.length === 5;
  const novaConsulta = divergente && cadastro[5]?.etapa === 4 && cadastro[5].conferencia && cadastro[5].reconferencia;
  // A etapa conta só uma vez. O histórico abaixo preserva o envio e todas as consultas.
  const inicioPreco = reconferenciaPreco || novaConsulta ? 5 : conferenciaPreco || precoLido ? 4 : 3;
  const comPreco = [...cadastro.slice(0, 3), ...cadastro.slice(inicioPreco)];
  const pausa = comPreco[5];
  const pausaIncerta = novaConsulta && comPreco[3].estado === 'CONFIRMADO' &&
    comPreco[4]?.etapa === 5 && comPreco[4].estado === 'CONFIRMADO' &&
    pausa?.etapa === 6 && !pausa.conferencia && pausa.estado === 'INCERTO' &&
    pausa.http.length === 12 && pausa.http.every(h => h === 200) && pausa.duracaoMs === null;
  const conferenciaPausa = dados.conferenciaPausa === true && pausaIncerta && comPreco.length === 6 &&
    !!categoria && !!composto && !!precoQueijo;
  const pausaLida = pausaIncerta && comPreco[6]?.etapa === 6 && comPreco[6].conferencia;
  const comQueijo = conferenciaPausa || pausaLida ? [...comPreco.slice(0, 5), ...comPreco.slice(6)] : comPreco;
  const envioSimples = comQueijo[6];
  const pausaSimplesIncerta = pausaLida && comQueijo[5].estado === 'CONFIRMADO' &&
    comQueijo[5].http.length === 15 && comQueijo[5].http.every(h => h === 200) &&
    envioSimples?.etapa === 7 && !envioSimples.conferencia && envioSimples.estado === 'INCERTO' &&
    envioSimples.http.length === 8 && envioSimples.http.every(h => h === 200) && envioSimples.duracaoMs === null;
  const conferenciaPausaSimples = dados.conferenciaPausaSimples === true && pausaSimplesIncerta &&
    comQueijo.length === 7 && !!categoria && !!simples && !!composto && !!precoSimples && !!precoQueijo;
  const pausaSimplesLida = pausaSimplesIncerta && comQueijo[7]?.etapa === 7 && comQueijo[7].conferencia &&
    !comQueijo[7].reconferencia && (comQueijo[7].estado !== 'CONFIRMADO' ||
      (comQueijo[7].http.length === 15 && comQueijo[7].http.every(h => h === 200) && comQueijo[7].duracaoMs === null));
  const sequencia = conferenciaPausaSimples || pausaSimplesLida ? [...comQueijo.slice(0, 6), ...comQueijo.slice(7)] : comQueijo;
  const confirmadas = sequencia.filter(l => l.estado === 'CONFIRMADO').length;
  const emOrdem = (!dados.retomada || retomada) && (!dados.conferencia || conferencia) &&
    (!dados.conferenciaSimples || conferenciaSimples) && (!dados.reconferenciaSimples || reconferencia) &&
    (!dados.conferenciaPreco || conferenciaPreco) && (!dados.reconferenciaPreco || reconferenciaPreco) &&
    (!dados.conferenciaPausa || conferenciaPausa) && (!dados.conferenciaPausaSimples || conferenciaPausaSimples) &&
    sequencia.every((l, i) => l.etapa === i + 1 && l.estado === 'CONFIRMADO');
  const etapa = sequencia.length + 1;
  const leitura = conferenciaPausaSimples ? 'pausa-simples' : conferenciaPausa ? 'pausa'
    : reconferenciaPreco ? 'contexto' : conferenciaPreco ? 'preco' : conferencia ? 'categoria'
    : reconferencia ? 'foto' : conferenciaSimples ? 'simples' : null;
  const acao = emOrdem && (conferencia ? 'Conferir categoria já criada'
    : conferenciaPausaSimples ? 'Conferir a pausa do item simples'
    : conferenciaPausa ? 'Conferir a pausa do Queijo'
    : reconferenciaPreco ? 'Reconferir preço-base e preço de entrega'
    : conferenciaPreco ? 'Conferir preço do item por leitura'
    : reconferencia ? 'Conferir novamente o item e a foto'
    : conferenciaSimples ? 'Conferir item simples já cadastrado' : etapasCatalog[etapa - 1]?.[1]);
  const atual = etapa === 4 ? precoComposto : etapa === 5 ? precoQueijo : null;
  const emCurso = historico.some(l => l.estado === 'PENDENTE' || l.estado === 'EM_EXECUCAO');
  const slug = ctx.parceiro.slug;
  const anterior = <Painel id="gestao-catalogo-test" titulo="Gestão do catálogo iFood TEST"
    subtitulo={`${loja} · Loja iFood final ${merchantFinal}`}
    acessorio={<Selo>{confirmadas} de {etapasCatalog.length}</Selo>}>
    <div className="space-y-4 break-words text-sm">
      {categoria && <dl className="grid gap-3 sm:grid-cols-2">
        <div><dt className="text-suave">Categoria de teste</dt><dd>{categoria}</dd></div>
        {simples && <div><dt className="text-suave">Item simples</dt><dd>{simples} · {preco(precoSimples)}
          {sequencia[6]?.etapa === 7 && sequencia[6].estado === 'CONFIRMADO' && ' · Pausado'}</dd></div>}
        {composto && <>
          <div><dt className="text-suave">Item com complementos</dt>
            <dd>{composto} · {dados.precoBaseComposto !== undefined
              ? <>Base {preco(dados.precoBaseComposto)} · Entrega (DEFAULT) {preco(precoComposto)}</>
              : preco(precoComposto)}
              {sequencia[7]?.etapa === 8 && sequencia[7].estado === 'CONFIRMADO' && ' · Pausado'}</dd></div>
          <div><dt className="text-suave">Complemento Queijo</dt><dd>{preco(precoQueijo)}
            {sequencia[5]?.etapa === 6 && sequencia[5].estado === 'CONFIRMADO' && ' · Pausado'}</dd></div>
        </>}
      </dl>}
      {acao ? <>
        <div className="space-y-2">
          <h3 className="font-semibold">Etapa {etapa} · {acao}</h3>
          {retomada && <p>A primeira tentativa terminou antes do envio. Confira o recibo no histórico abaixo e procure
            a categoria <strong>{categoria}</strong> no Portal do Parceiro. Se ela já existir, não prossiga.</p>}
          {conferencia && <p>O iFood respondeu HTTP 201. Confira se a categoria <strong>{categoria}</strong> está vazia
            no Portal do Parceiro. O ERP consultará o catálogo e a oferta original sem reenviar a criação.</p>}
          {etapa === 1 && !retomada && !conferencia && <p>O iFood receberá uma nova categoria com o nome FlowFoods TEST e um código exclusivo.
            Nas próximas etapas, você poderá incluir dois itens, alterar preços e pausar os itens e o complemento Queijo.</p>}
          {reconferencia && <p>A primeira consulta parou na leitura do item. O ERP vai conferir novamente os dados
            e o endereço da foto, sem reenviar o produto ou a imagem.</p>}
          {(conferenciaSimples || reconferencia) && <p>Confira o item da categoria <strong>{categoria}</strong> no Portal do Parceiro.
            O ERP consultará o catálogo sem reenviar a foto nem cadastrar o item novamente.</p>}
          {!leitura && (etapa === 2 || etapa === 3) && <p>O item ficará disponível na categoria {categoria}. Use dados fictícios.</p>}
          {etapa === 3 && <ul className="list-disc space-y-1 pl-5">
            <li>Adicionais · até 2 escolhas opcionais. Queijo por R$ 3,50 e Tomate por R$ 2,50.</li>
            <li>Molhos · 1 escolha opcional. Molho da casa por R$ 1,50.</li>
          </ul>}
          {reconferenciaPreco && <p>O ERP vai verificar na lista e no detalhe de <strong>{composto}</strong> se o preço-base
            continua em {preco(precoComposto)} e se a entrega (DEFAULT) mostra {preco(dados.precoParaConferir ?? null)}.
            A consulta preserva os recibos e não mede o prazo da alteração anterior.</p>}
          {conferenciaPreco && <p>O último preço confirmado de <strong>{composto}</strong> era {preco(precoComposto)}.
            Confira se o Portal do Parceiro mostra {preco(dados.precoParaConferir ?? null)}.
            O ERP vai consultar o catálogo sem reenviar a alteração. Essa consulta não mede o prazo da mudança anterior.</p>}
          {etapa === 4 && !leitura && <p>Você vai alterar o preço de <strong>{composto}</strong>, hoje em {preco(precoComposto)}.</p>}
          {etapa === 5 && <p>Você vai alterar o preço de <strong>Queijo</strong> em {composto}, hoje em {preco(precoQueijo)}.</p>}
          {conferenciaPausa && <p>O ERP vai conferir se o <strong>Queijo</strong> de {composto} está pausado na lista
            e no detalhe do item, inclusive na entrega (DEFAULT). A consulta gera um novo recibo e preserva o envio original.</p>}
          {etapa === 6 && !leitura && <p>O complemento <strong>Queijo</strong> ficará indisponível em {composto}.</p>}
          {conferenciaPausaSimples && <p>O ERP vai verificar se <strong>{simples}</strong> está pausado na lista e
            no detalhe, inclusive na entrega (DEFAULT). A consulta preserva o recibo original e não altera o cardápio.</p>}
          {etapa >= 7 && !leitura && <p>O item <strong>{etapa === 7 ? simples : composto}</strong> ficará indisponível no iFood TEST.</p>}
        </div>
        <FormularioGestao key={`${slug}/${ofertaId}/${etapa}/${retomada}/${leitura}`} etapa={etapa} acao={acao} precoAtual={atual}
          retomada={retomada} conferencia={leitura}
          solicitar={solicitarEtapaCatalogo.bind(null, slug, ofertaId, etapa)} />
      </> : <p role="status">{emOrdem && confirmadas === etapasCatalog.length
        ? 'Todas as etapas do catálogo TEST foram confirmadas.'
        : emCurso ? 'Aguarde a confirmação desta etapa para continuar.'
        : 'Sequência interrompida. Confira o histórico e o catálogo do iFood antes de qualquer nova ação.'}</p>}
      <AtualizarAndamento />
      <Historico linhas={historico} />
    </div>
  </Painel>;
  if (!dados.oficial?.clientId || !emOrdem || confirmadas !== etapasCatalog.length) return anterior;
  const ultima = dados.oficial.historico.at(-1);
  const ensaio = ultima?.etapa === 17 && ultima.estado === 'CONFIRMADO'
    ? await EnsaioDoCatalogo({ ctx, ofertaId, loja, final: merchantFinal })
    : null;
  return <>
    <PainelOficial oficial={dados.oficial} slug={slug} ofertaId={ofertaId} loja={loja} merchantFinal={merchantFinal} />
    {ensaio}
    <details>
      <summary className="cursor-pointer py-3 text-sm font-semibold">Testes anteriores · 8 de 8</summary>
      {anterior}
    </details>
  </>;
}
