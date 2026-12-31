'use client';

import { FormularioComAcao } from '@/components/erp/ui/formulario-com-acao';

/**
 * Central de Integrações (INT-1.8, primeira parte) — formulários do nível 1. O servidor confere tudo de novo; aqui só se
 * escolhe e se confirma. O que tira acesso ou para a busca (bloquear, desligar, ativar, pausar) pede confirmação em dois
 * passos; cancelar devolve o foco ao botão que abriu. Depois de um envio com erro, o foco vai ao primeiro campo com erro (ou à
 * resposta); depois de um cadastro certo, o formulário limpa.
 */

/**
 * Central de Integrações (INT-1.8, primeira parte) — formulários do nível 1. O servidor confere tudo de novo; aqui só se
 * escolhe e se confirma. O que tira acesso ou para a busca (bloquear, desligar, ativar, pausar) pede confirmação em dois
 * passos; cancelar devolve o foco ao botão que abriu. Depois de um envio com erro, o foco vai ao primeiro campo com erro (ou à
 * resposta); depois de um cadastro certo, o formulário limpa.
 */
import { useEffect, useId, useRef, useState, type RefObject, useActionState } from 'react';

import { BotaoEnviar } from '@/components/erp/ui/botoes';
import { AJUDA, CAMPO, Erro, MARCAR, ROTULO, Resultado, type EstadoForm } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { Confirmacao } from '@/components/erp/telas/equipe/escolhas';
import type { PedidoDecisaoCatalog } from '@/lib/integracoes/core/emissao-catalog-producao';
import type { PedidoEncerramentoCatalog } from '@/lib/integracoes/core/encerrar-catalog-producao';
import type { PedidoReleituraAnalytics } from '@/lib/integracoes/core/situacao-analytics-campos';
import {
  acaoDecidirLeituraCatalog,
  acaoEncerrarCatalogSemLeitura,
  acaoDesligarConexao,
  acaoIncluirAvaliacoesNoAppDeTeste,
  acaoIncluirFinanceiroNoAppDeTeste,
  acaoLigarConexao,
  acaoMarcarHomologacao,
  acaoMudarLiberacao,
  acaoMudarModulo,
  acaoPrepararModulo,
  acaoRegistrarApp,
  acaoSolicitarReleitura,
} from './actions';

const MODULOS = [
  { valor: 'ANALYTICS', rotulo: 'Analytics (números da loja)' },
  { valor: 'FINANCIAL', rotulo: 'Financeiro' },
  { valor: 'REVIEW', rotulo: 'Avaliações' },
  { valor: 'MERCHANT', rotulo: 'Loja (status e horários)' },
  { valor: 'CATALOG', rotulo: 'Cardápio (consulta manual em produção)' },
];

/** A cada envio: com erro, foco no primeiro campo com erro (ou na resposta); com sucesso, limpa se for cadastro. */
function useFocoDoEnvio(estado: EstadoForm, form: RefObject<HTMLFormElement | null>, limparNoSucesso = false) {
  const vez = estado?.vez ?? 0;
  const ok = estado?.ok ?? false;
  useEffect(() => {
    const f = form.current;
    if (!vez || !f) return;
    if (ok) {
      if (limparNoSucesso) f.reset();
      return;
    }
    const alvo = f.querySelector<HTMLElement>('[aria-invalid="true"]') ?? f.querySelector<HTMLElement>('[data-resposta]');
    alvo?.focus();
  }, [vez, ok, form, limparNoSucesso]);
}

/** A resposta do envio, focável (o foco vem para cá quando o erro não é de um campo). */
function Resposta({ estado }: { estado: EstadoForm }) {
  return (
    <div data-resposta tabIndex={-1} className="focus:outline-none">
      <Resultado estado={estado} />
    </div>
  );
}

export function FormReleituraAnalytics({ slug, pedido }: { slug: string; pedido: PedidoReleituraAnalytics }) {
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acaoSolicitarReleitura.bind(null, slug, pedido), null);
  const form = useRef<HTMLFormElement>(null);
  useFocoDoEnvio(estado, form);
  return (
    <FormularioComAcao ref={form} action={enviar} className="space-y-2">
      <BotaoEnviar variante="secundario" pendente="Solicitando…">Solicitar releitura do dia</BotaoEnviar>
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}

/** Botão que abre uma confirmação; cancelar fecha e devolve o foco a ele. */
function useConfirmacao() {
  const [aberta, setAberta] = useState(false);
  const abridor = useRef<HTMLButtonElement>(null);
  const cancelar = () => {
    setAberta(false);
    requestAnimationFrame(() => abridor.current?.focus());
  };
  return { aberta, abrir: () => setAberta(true), cancelar, abridor };
}

export function FormIncluirModuloNoAppDeTeste({ appId, nome, modulo, cadastrado }: {
  appId: string; nome: string; modulo: 'FINANCIAL' | 'REVIEW'; cadastrado: boolean;
}) {
  const ehReview = modulo === 'REVIEW';
  const rotulo = ehReview ? 'Avaliações' : 'Financeiro';
  const acao = ehReview ? acaoIncluirAvaliacoesNoAppDeTeste : acaoIncluirFinanceiroNoAppDeTeste;
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acao.bind(null, appId), null);
  const form = useRef<HTMLFormElement>(null);
  const confirmacaoErroId = useId();
  const erro = estado?.erros?.conferido;
  useFocoDoEnvio(estado, form);
  if (cadastrado && !estado) return null;
  return (
    <FormularioComAcao ref={form} action={enviar} aria-label={`Incluir ${rotulo} no cadastro de ${nome}`} className="space-y-2">
      {!cadastrado && ehReview && (
        <div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className={MARCAR} name="conferido" value="sim" aria-invalid={!!erro} aria-describedby={erro ? confirmacaoErroId : undefined} />
            <span>Conferi que este app TEST tem Avaliações no iFood Developer.</span>
          </label>
          <Erro id={confirmacaoErroId} texto={erro} />
        </div>
      )}
      {!cadastrado && <BotaoEnviar variante="secundario" pendente="Incluindo…">Incluir {rotulo} no cadastro</BotaoEnviar>}
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}

export function FormCadastrarApp() {
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acaoRegistrarApp, null);
  const form = useRef<HTMLFormElement>(null);
  useFocoDoEnvio(estado, form, true);
  const erro = (c: string) => estado?.erros?.[c];
  return (
    <FormularioComAcao ref={form} action={enviar} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="app-ambiente" className={ROTULO}>
            Ambiente
          </label>
          <select id="app-ambiente" name="ambiente" defaultValue="PRODUCAO" className={CAMPO} aria-invalid={!!erro('ambiente')} aria-describedby="app-ambiente-erro">
            <option value="PRODUCAO">Produção</option>
            <option value="TEST">Ambiente de teste</option>
          </select>
          <Erro id="app-ambiente-erro" texto={erro('ambiente')} />
        </div>
        <div>
          <label htmlFor="app-categoria" className={ROTULO}>
            Categoria no iFood
          </label>
          <select id="app-categoria" name="categoria" defaultValue="BI" className={CAMPO} aria-invalid={!!erro('categoria')} aria-describedby="app-categoria-erro">
            <option value="BI">BI</option>
            <option value="FINANCAS">Finanças</option>
            <option value="AVALIACOES">Avaliações</option>
            <option value="CATALOG">Catálogo</option>
            <option value="TEST">Teste</option>
          </select>
          <Erro id="app-categoria-erro" texto={erro('categoria')} />
        </div>
      </div>
      <div>
        <label htmlFor="app-nome" className={ROTULO}>
          Nome do app
        </label>
        <input id="app-nome" name="nome" maxLength={80} autoComplete="off" className={CAMPO} aria-invalid={!!erro('nome')} aria-describedby="app-nome-ajuda app-nome-erro" />
        <p id="app-nome-ajuda" className={AJUDA}>
          Ex.: FlowFoods ERP · BI
        </p>
        <Erro id="app-nome-erro" texto={erro('nome')} />
      </div>
      <div>
        <label htmlFor="app-client-id" className={ROTULO}>
          Client ID
        </label>
        <input id="app-client-id" name="clientId" maxLength={100} autoComplete="off" spellCheck={false} className={`${CAMPO} font-mono`} aria-invalid={!!erro('clientId')} aria-describedby="app-client-id-ajuda app-client-id-erro" />
        <p id="app-client-id-ajuda" className={AJUDA}>
          Está no iFood Developer, em Meus aplicativos. O Client ID não é segredo.
        </p>
        <Erro id="app-client-id-erro" texto={erro('clientId')} />
      </div>
      <div>
        <label htmlFor="app-segredo" className={ROTULO}>
          Nome da variável do segredo
        </label>
        <input
          id="app-segredo"
          name="nomeDoSegredo"
          maxLength={64}
          autoComplete="off"
          spellCheck={false}
          className={`${CAMPO} font-mono`}
          aria-invalid={!!erro('nomeDoSegredo')}
          aria-describedby="app-segredo-ajuda app-segredo-erro"
        />
        <p id="app-segredo-ajuda" className={AJUDA}>
          Só o nome, ex.: IFOOD_BI_CLIENT_SECRET. O segredo em si vai no painel do Dokploy e nunca é colado aqui.
          Para Catálogo, use IFOOD_CATALOG_CLIENT_SECRET.
        </p>
        <Erro id="app-segredo-erro" texto={erro('nomeDoSegredo')} />
      </div>
      <fieldset aria-describedby="app-modulos-ajuda app-modulos-erro">
        <legend className={ROTULO}>Módulos que o app usa</legend>
        <p id="app-modulos-ajuda" className={`${AJUDA} mb-2 mt-0`}>
          BI usa Analytics. Finanças usa Financeiro e Loja. Avaliações usa Avaliações e Loja.
          Catálogo usa apenas Cardápio. O ambiente de teste mantém os quatro módulos anteriores.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {MODULOS.map((m, i) => (
            <label key={m.valor} className="flex min-h-11 items-center gap-2.5 text-sm text-texto">
              <input
                type="checkbox"
                name="modulos"
                value={m.valor}
                className={MARCAR}
                defaultChecked={m.valor === 'ANALYTICS'}
                aria-invalid={i === 0 && !!erro('modulos') ? true : undefined}
              />
              {m.rotulo}
            </label>
          ))}
        </div>
        <Erro id="app-modulos-erro" texto={erro('modulos')} />
      </fieldset>
      <BotaoEnviar variante="secundario" pendente="Cadastrando…">
        Cadastrar app
      </BotaoEnviar>
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}

/** Liberar (um passo) ou bloquear (com confirmação). Quem usa passa `key={liberado}`: ao virar, a confirmação fecha. */
export function FormLiberacao({ slug, liberado }: { slug: string; liberado: boolean }) {
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acaoMudarLiberacao.bind(null, slug), null);
  const form = useRef<HTMLFormElement>(null);
  useFocoDoEnvio(estado, form);
  const c = useConfirmacao();
  return (
    <FormularioComAcao ref={form} action={enviar} className="space-y-3">
      <input type="hidden" name="liberado" value={liberado ? 'nao' : 'sim'} />
      {liberado ? (
        c.aberta ? (
          <Confirmacao
            titulo="Bloquear o módulo Integração?"
            detalhe="O parceiro deixa de ver as integrações e nenhuma busca roda para ele. Nada é apagado; liberar de novo devolve o acesso."
            confirmar="Bloquear"
            tipoConfirmar="submit"
            onCancelar={c.cancelar}
          />
        ) : (
          <button ref={c.abridor} type="button" onClick={c.abrir} className={classeDeBotao('secundario', 'w-full')}>
            Bloquear módulo
          </button>
        )
      ) : (
        <BotaoEnviar variante="secundario" pendente="Liberando…" className="w-full">
          Liberar módulo
        </BotaoEnviar>
      )}
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}

export function FormHomologacao({ slug, marcado }: { slug: string; marcado: boolean }) {
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acaoMarcarHomologacao.bind(null, slug), null);
  const form = useRef<HTMLFormElement>(null);
  useFocoDoEnvio(estado, form);
  return (
    <FormularioComAcao ref={form} action={enviar} noValidate className="space-y-3">
      <input type="hidden" name="valor" value={marcado ? 'nao' : 'sim'} />
      {!marcado && (
        <div>
          <label className="flex min-h-11 items-center gap-2.5 text-sm text-texto">
            <input type="checkbox" name="soTestes" value="sim" className={MARCAR} aria-invalid={!!estado?.erros?.soTestes} aria-describedby="so-testes-erro" />
            Este parceiro existe só para testes. Nenhum restaurante de verdade usa este acesso.
          </label>
          <Erro id="so-testes-erro" texto={estado?.erros?.soTestes} />
        </div>
      )}
      <BotaoEnviar variante="secundario" pendente="Gravando…" className="w-full">
        {marcado ? 'Tirar a marca de testes' : 'Marcar como parceiro de testes'}
      </BotaoEnviar>
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}

export function FormLigarLoja({
  slug,
  lojas,
  marcas,
  ambienteRotulo,
}: {
  slug: string;
  lojas: { id: string; nome: string }[];
  marcas: { id: string; nome: string }[];
  ambienteRotulo: string;
}) {
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acaoLigarConexao.bind(null, slug), null);
  const form = useRef<HTMLFormElement>(null);
  useFocoDoEnvio(estado, form, true);
  const erro = (c: string) => estado?.erros?.[c];
  return (
    <FormularioComAcao ref={form} action={enviar} noValidate className="space-y-4">
      <p className="text-[13px] text-suave">
        Ambiente desta ligação: <span className="font-semibold text-texto">{ambienteRotulo}</span>. Ele vem da marca do parceiro, não se escolhe aqui.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ligar-loja" className={ROTULO}>
            Loja do parceiro
          </label>
          <select id="ligar-loja" name="lojaId" defaultValue="" className={CAMPO} aria-invalid={!!erro('lojaId')} aria-describedby="ligar-loja-erro">
            <option value="" disabled>
              Escolha a loja
            </option>
            {lojas.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nome}
              </option>
            ))}
          </select>
          <Erro id="ligar-loja-erro" texto={erro('lojaId')} />
        </div>
        <div>
          <label htmlFor="ligar-marca" className={ROTULO}>
            Marca (opcional)
          </label>
          <select id="ligar-marca" name="marcaId" defaultValue="" className={CAMPO} aria-invalid={!!erro('marcaId')} aria-describedby="ligar-marca-erro">
            <option value="">Sem marca</option>
            {marcas.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </select>
          <Erro id="ligar-marca-erro" texto={erro('marcaId')} />
        </div>
      </div>
      <div>
        <label htmlFor="ligar-nome" className={ROTULO}>
          Nome da loja no iFood
        </label>
        <input id="ligar-nome" name="nomeExterno" maxLength={120} autoComplete="off" className={CAMPO} aria-invalid={!!erro('nomeExterno')} aria-describedby="ligar-nome-erro" />
        <Erro id="ligar-nome-erro" texto={erro('nomeExterno')} />
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div>
          <label htmlFor="ligar-id" className={ROTULO}>
            Id da loja no iFood
          </label>
          <input
            id="ligar-id"
            name="idExterno"
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            className={`${CAMPO} font-mono`}
            aria-invalid={!!erro('idExterno')}
            aria-describedby="ligar-id-ajuda ligar-id-erro"
          />
          <p id="ligar-id-ajuda" className={AJUDA}>
            Como aparece no Portal do Parceiro: 8-4-4-4-12 letras e números.
          </p>
          <Erro id="ligar-id-erro" texto={erro('idExterno')} />
        </div>
        <div>
          <label htmlFor="ligar-curto" className={ROTULO}>
            Id curto (opcional)
          </label>
          <input id="ligar-curto" name="idCurto" maxLength={40} autoComplete="off" spellCheck={false} className={`${CAMPO} font-mono`} aria-invalid={!!erro('idCurto')} aria-describedby="ligar-curto-erro" />
          <Erro id="ligar-curto-erro" texto={erro('idCurto')} />
        </div>
      </div>
      {erro('ambiente') && <p className="text-[13px] text-erro">{erro('ambiente')}</p>}
      <BotaoEnviar variante="primario" pendente="Ligando…">
        Ligar loja
      </BotaoEnviar>
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}

export function FormDesligar({ slug, conexaoId, nome }: { slug: string; conexaoId: string; nome: string }) {
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acaoDesligarConexao.bind(null, slug, conexaoId), null);
  const form = useRef<HTMLFormElement>(null);
  useFocoDoEnvio(estado, form);
  const c = useConfirmacao();
  return (
    <FormularioComAcao ref={form} action={enviar} className="space-y-2">
      {c.aberta ? (
        <Confirmacao
          titulo={`Desligar ${nome}?`}
          detalhe="Os módulos ativos desta loja são pausados junto. A ligação fica no histórico; para voltar, ligue de novo."
          confirmar="Desligar"
          tipoConfirmar="submit"
          onCancelar={c.cancelar}
        />
      ) : (
        <button ref={c.abridor} type="button" onClick={c.abrir} className={classeDeBotao('secundario')}>
          Desligar loja
        </button>
      )}
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}

export function FormEncerrarCatalog({ slug, pedido, nome, clientId }: {
  slug: string; pedido: PedidoEncerramentoCatalog; nome: string; clientId: string;
}) {
  const [estado, enviar, pendente] = useActionState<EstadoForm, FormData>(acaoEncerrarCatalogSemLeitura.bind(null, slug, pedido), null);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const [copia, setCopia] = useState('');
  const [divergente, setDivergente] = useState(false);
  const confere = !!clientId && copia === clientId;
  useFocoDoEnvio(estado, form);

  return (
    <details className="border-t border-linha pt-2 text-[13px] text-suave" onToggle={event => {
      if (!event.currentTarget.open) {
        setCopia('');
        setDivergente(false);
        form.current?.reset();
      }
    }}>
      <summary className="cursor-pointer py-2 font-medium text-texto">Arquivar app de Catálogo desativado</summary>
      <FormularioComAcao ref={form} className="space-y-3 py-2" action={dados => {
        // O campo de cópia não tem nome. Só o identificador público já conferido sai do navegador.
        if (!confere || dados.get('confirmado') !== 'sim') return;
        const envio = new FormData();
        envio.set('confirmado', 'sim');
        envio.set('identificador', clientId);
        enviar(envio);
      }}>
        <p>Use apenas se o iFood já desativou <strong className="text-texto">{nome}</strong>. O ERP arquiva o app em todo o sistema e seu único vínculo, nesta loja. O histórico e as demais integrações ficam preservados.</p>
        <p>Depois, cadastre o substituto e registre o novo parecer e o acesso da loja. O novo app não herda aprovações.</p>
        <div>
          <label className={ROTULO} htmlFor={id}>Client ID público do app desativado</label>
          <input id={id} className={`${CAMPO} font-mono`} type="text" autoComplete="off" autoCapitalize="none"
            spellCheck={false} required value={copia} aria-invalid={divergente} aria-describedby={`${id}-ajuda ${id}-erro`}
            onChange={event => {
              const valor = event.currentTarget.value;
              const valido = clientId.startsWith(valor);
              setCopia(valido ? valor : '');
              setDivergente(!valido);
            }} />
          <p className={AJUDA} id={`${id}-ajuda`}>Copie do cadastro do app no iFood. Nunca cole o Client Secret.</p>
          <Erro id={`${id}-erro`} texto={divergente ? 'O identificador difere do cadastro. Confira o app e copie o Client ID público.' : undefined} />
        </div>
        <label className="flex min-h-11 items-center gap-2 text-texto">
          <input className={MARCAR} type="checkbox" name="confirmado" value="sim" required />
          Confirmei que o iFood desativou este app e quero arquivá-lo no ERP.
        </label>
        <BotaoEnviar variante="secundario" disabled={!confere || pendente} pendente="Arquivando…">Arquivar app e vínculo</BotaoEnviar>
        <Resposta estado={estado} />
      </FormularioComAcao>
    </details>
  );
}

export function FormDecisaoCatalog({ slug, pedido, loja }: { slug: string; pedido: PedidoDecisaoCatalog; loja: string }) {
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acaoDecidirLeituraCatalog.bind(null, slug, pedido), null);
  const form = useRef<HTMLFormElement>(null);
  useFocoDoEnvio(estado, form);
  const { aberta, abrir, cancelar, abridor } = useConfirmacao();
  const revogar = pedido.acao === 'revogar';
  const importar = pedido.acao === 'importar';
  return (
    <FormularioComAcao ref={form} action={enviar} className="space-y-2">
      {aberta ? (
        <>
          <input type="hidden" name="confirmado" value="sim" />
          <Confirmacao
            titulo={revogar ? `Revogar a autorização de consulta de ${loja}?`
              : importar ? `Importar categorias e produtos de ${loja}?` : `Autorizar uma consulta de ${loja}?`}
            detalhe={revogar ? 'A revogação impede o uso da autorização enquanto a consulta ainda não começou.'
              : importar ? 'Uma importação manual em até 15 minutos. O ERP guardará o catálogo padrão, categorias, itens, complementos, preços, descrições e caminhos de imagem para revisão (até 400 consultas, sem repetição). Não altera o iFood nem vincula fichas.'
              : 'Permite listar os catálogos desta loja uma vez nos próximos 15 minutos. A consulta é manual e não altera o cardápio.'}
            confirmar={revogar ? 'Confirmar revogação' : importar ? 'Autorizar importação única' : 'Autorizar uma vez'}
            tipoConfirmar="submit"
            onCancelar={cancelar}
          />
        </>
      ) : (
        <button ref={abridor} type="button" onClick={abrir} className={classeDeBotao('secundario')}>
          {revogar ? 'Revogar autorização de consulta' : importar ? 'Importar categorias e produtos' : 'Autorizar uma consulta'}
        </button>
      )}
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}

export function FormPrepararModulo({ slug, conexaoId, opcoes, semOpcao }: { slug: string; conexaoId: string; opcoes: { valor: string; rotulo: string }[]; semOpcao: string }) {
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acaoPrepararModulo.bind(null, slug, conexaoId), null);
  const form = useRef<HTMLFormElement>(null);
  useFocoDoEnvio(estado, form);
  const id = `preparar-${conexaoId}`;
  if (opcoes.length === 0) return <p className="text-[13px] text-suave">{semOpcao}</p>;
  return (
    <FormularioComAcao ref={form} action={enviar} noValidate className="space-y-2">
      <label htmlFor={id} className={ROTULO}>
        Preparar módulo
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <select id={id} name="appModulo" defaultValue="" className={`${CAMPO} min-w-0 flex-1`} aria-invalid={!!estado?.erros?.appModulo} aria-describedby={`${id}-erro`}>
          <option value="" disabled>
            Escolha o app e o módulo
          </option>
          {opcoes.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.rotulo}
            </option>
          ))}
        </select>
        <BotaoEnviar variante="secundario" pendente="Preparando…">
          Preparar
        </BotaoEnviar>
      </div>
      <Erro id={`${id}-erro`} texto={estado?.erros?.appModulo} />
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}

const PEDE_CONFIRMACAO: Record<string, { titulo: string; detalhe: string; confirmar: string }> = {
  ativar: { titulo: 'Ativar este módulo?', detalhe: 'Em produção, a coleta de Analytics exige app homologado, acesso autorizado e integração liberada, além da coleta geral habilitada. Ativar não confirma uma leitura. TEST fica fora da rotina automática.', confirmar: 'Ativar' },
  pausar: { titulo: 'Pausar este módulo?', detalhe: 'A busca desta loja para até você retomar. Nada é apagado.', confirmar: 'Pausar' },
};

/**
 * As ações que valem agora para um módulo, num formulário só (fica montado entre um estado e outro: a recusa do servidor
 * aparece aqui). Dando certo, a página volta com o aviso no topo.
 */
export function FormAcoesDoModulo({ slug, moduloId, acoes, catalogo }: { slug: string; moduloId: string; acoes: readonly { acao: string; rotulo: string }[]; catalogo?: boolean }) {
  const [estado, enviar] = useActionState<EstadoForm, FormData>(acaoMudarModulo.bind(null, slug, moduloId), null);
  const form = useRef<HTMLFormElement>(null);
  useFocoDoEnvio(estado, form);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const abridores = useRef<Record<string, HTMLButtonElement | null>>({});
  const cancelar = () => {
    const quem = confirmando;
    setConfirmando(null);
    requestAnimationFrame(() => (quem ? abridores.current[quem]?.focus() : undefined));
  };
  const confirmacao = (acao: string) => catalogo && acao === 'autorizar' ? {
    titulo: 'A loja aprovou este app no iFood?',
    detalhe: 'Confira o app e a loja no portal. O registro guarda a autorização sem consultar ou alterar o cardápio.',
    confirmar: 'Conferi a aprovação',
  } : PEDE_CONFIRMACAO[acao];
  const pede = confirmando ? confirmacao(confirmando) : null;
  return (
    <FormularioComAcao ref={form} action={enviar} className="space-y-2">
      {pede && confirmando ? (
        <>
          <input type="hidden" name="acao" value={confirmando} />
          {catalogo && confirmando === 'autorizar' && <input type="hidden" name="conferiuCatalog" value="sim" />}
          <Confirmacao titulo={pede.titulo} detalhe={pede.detalhe} confirmar={pede.confirmar} tipoConfirmar="submit" onCancelar={cancelar} />
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {acoes.map((a) =>
            confirmacao(a.acao) ? (
              <button
                key={a.acao}
                ref={(el) => {
                  abridores.current[a.acao] = el;
                }}
                type="button"
                onClick={() => setConfirmando(a.acao)}
                className={classeDeBotao('secundario')}
              >
                {a.rotulo}
              </button>
            ) : (
              <BotaoEnviar key={a.acao} variante="secundario" pendente="Gravando…" nome="acao" valor={a.acao}>
                {a.rotulo}
              </BotaoEnviar>
            ),
          )}
        </div>
      )}
      <Resposta estado={estado} />
    </FormularioComAcao>
  );
}
