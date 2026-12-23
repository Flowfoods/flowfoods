'use client';

import Image from 'next/image';
import { useState, useTransition, type FormEvent } from 'react';
import { MensagemDeResposta, type RespostaDeAcao } from '@/components/erp/ui/botoes';
import { Campo, CAMPO, MARCAR } from '@/components/erp/ui/campos';
import { classeDeBotao } from '@/components/erp/ui/estilos';
import { formatarDinheiro, lerDinheiro } from '@/lib/erp/unidades';

export function FormularioGestao({ etapa, acao, precoAtual, retomada, conferencia, solicitar }: {
  retomada: boolean;
  conferencia: 'categoria' | 'simples' | 'foto' | 'preco' | 'contexto' | 'pausa' | 'pausa-simples' | null;
  etapa: number; acao: string; precoAtual: number | null; solicitar: (dados: FormData) => Promise<RespostaDeAcao>;
}) {
  const cadastro = !conferencia && (etapa === 2 || etapa === 3);
  const pedePreco = !conferencia && (cadastro || etapa === 4 || etapa === 5);
  const [preco, definirPreco] = useState('');
  const [exemplo, usarExemplo] = useState(false);
  const fotoDeExemplo = cadastro && etapa === 3 && exemplo;
  const [confirmado, confirmar] = useState(false);
  const [resposta, responder] = useState<RespostaDeAcao | null>(null);
  const [pendente, iniciar] = useTransition();
  const [incerto, marcarIncerto] = useState(false);
  const bloqueado = pendente || resposta?.ok || incerto;
  const centavos = /^\d{1,3}(,\d{1,2})?$/.test(preco) ? lerDinheiro(preco) : null;
  const problema = !pedePreco || !preco ? undefined
    : !centavos ? 'Digite um valor de R$ 0,01 a R$ 999,99. Use vírgula para os centavos.'
    : centavos === precoAtual ? 'Informe um preço diferente do atual.' : undefined;

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (bloqueado || !confirmado || problema) return;
    const dados = new FormData(evento.currentTarget);
    const foto = dados.get('foto');
    // O transporte da ação pode dar nome ao File vazio gerado pelo navegador.
    if (foto && typeof foto !== 'string' && !foto.name && !foto.size && dados.getAll('foto').length === 1) {
      dados.delete('foto');
    }
    if (foto && typeof foto !== 'string' && foto.size > 240 * 1024) {
      responder({ ok: false, mensagem: 'A foto excede 240 KB. Escolha um arquivo menor.' });
      confirmar(false);
      return;
    }
    confirmar(false);
    iniciar(async () => {
      try {
        responder(await solicitar(dados));
      } catch {
        marcarIncerto(true);
        responder({ ok: false, mensagem: 'A resposta não chegou. Atualize o andamento e confira o histórico.' });
      }
    });
  }

  return <form method="post" onSubmit={enviar} className="space-y-3" aria-busy={pendente}>
    <fieldset disabled={bloqueado} className="min-w-0 space-y-3" onChange={() => { confirmar(false); responder(null); }}>
      <legend className="sr-only">{acao}</legend>
      {cadastro && <>
        <Campo id="catalogo-test-nome" rotulo="Nome do item">
          <input className={CAMPO} id="catalogo-test-nome" name="nome" maxLength={100} required />
        </Campo>
        <Campo id="catalogo-test-descricao" rotulo="Descrição">
          <input className={CAMPO} id="catalogo-test-descricao" name="descricao" maxLength={500} required />
        </Campo>
        {etapa === 3 && <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-texto">
          <input type="checkbox" name="fotoExemplo" value="sanduiche" className={MARCAR}
            checked={fotoDeExemplo} onChange={e => usarExemplo(e.target.checked)} />
          <Image src="/catalogo-test/sanduiche.jpg" alt="" width={64} height={64} unoptimized
            className="shrink-0 rounded-campo" />
          <span>Usar foto de exemplo do sanduíche</span>
        </label>}
        <Campo id="catalogo-test-foto" rotulo="Foto do item (opcional)"
          ajuda={fotoDeExemplo ? 'Somente a foto de exemplo será enviada. Desmarque a opção para usar outro arquivo.' : 'Use um arquivo PNG ou JPG de até 240 KB.'}>
          <input className={CAMPO + ' min-w-0'} id="catalogo-test-foto" name="foto" type="file" disabled={fotoDeExemplo}
            accept="image/png,image/jpeg,.jpg,.jpeg" />
        </Campo>
      </>}
      {pedePreco && <div className="max-w-xs">
        <Campo id="catalogo-test-preco" rotulo={cadastro ? 'Preço do item (R$)' : 'Novo preço (R$)'} erro={problema}>
          <input className={CAMPO} id="catalogo-test-preco" name="preco" inputMode="decimal" placeholder="0,00"
            aria-invalid={!!problema} aria-describedby={problema ? 'catalogo-test-preco-erro' : undefined}
            required maxLength={6} value={preco} onChange={e => definirPreco(e.target.value)} />
        </Campo>
      </div>}
    </fieldset>
    <label className="flex min-h-11 items-center gap-3">
      <input type="checkbox" name="confirmado" value={conferencia === 'contexto' ? 'reconferir-preco'
        : conferencia ? `conferir-${conferencia}` : retomada ? 'retomar-categoria' : 'sim'} className={MARCAR} checked={confirmado}
        required disabled={bloqueado || !!problema || (pedePreco && !centavos)} onChange={e => confirmar(e.target.checked)} />
      <span>{conferencia === 'pausa-simples'
        ? 'Vi o item simples pausado no Portal do Parceiro. Autorizo apenas a consulta, sem reenviar a pausa ou reativar o item.'
        : conferencia === 'pausa'
        ? 'Vi o Queijo pausado no Portal do Parceiro. Autorizo apenas a consulta, sem reenviar a pausa ou reativar o complemento.'
        : conferencia === 'contexto'
        ? 'Autorizo apenas a leitura do preço-base e do preço de entrega (DEFAULT), sem reenviar a alteração.'
        : conferencia === 'preco'
        ? 'Conferi o preço solicitado no Portal do Parceiro e autorizo apenas a consulta.'
        : conferencia === 'foto'
        ? 'Conferi as cinco consultas no histórico e vi um único item com a foto e o preço corretos no Portal do Parceiro.'
        : conferencia === 'simples'
        ? 'Conferi o recibo da foto (HTTP 201) e do item (HTTP 200). Vi um único item com a foto e o preço corretos no Portal do Parceiro.'
        : conferencia === 'categoria'
        ? 'Conferi o recibo HTTP 201 e vi a categoria vazia no Portal do Parceiro.'
        : retomada
        ? 'Conferi o recibo e a ausência da categoria no Portal do Parceiro. Autorizo uma nova tentativa no iFood TEST.'
        : pedePreco && !problema && centavos
        ? `Confirmo o preço de ${formatarDinheiro(centavos)} e autorizo a alteração no iFood TEST.`
        : 'Autorizo esta alteração no iFood TEST.'}</span>
    </label>
    <button type="submit" className={classeDeBotao(etapa >= 6 && !conferencia ? 'perigo' : 'primario')} disabled={!confirmado || bloqueado || !!problema}>
      {pendente ? 'Solicitando…' : conferencia === 'pausa-simples' ? 'Conferir pausa do item no iFood TEST'
        : conferencia === 'pausa' ? 'Conferir pausa no iFood TEST'
        : conferencia === 'contexto' ? 'Reconferir preços no iFood TEST'
        : conferencia === 'preco' ? 'Conferir preço no iFood TEST'
        : conferencia === 'foto' ? 'Conferir novamente no iFood TEST'
        : conferencia === 'simples' ? 'Conferir item simples no iFood TEST'
        : conferencia === 'categoria' ? 'Conferir categoria no iFood TEST' : retomada ? 'Retomar criação da categoria' : 'Enviar ao iFood TEST'}
    </button>
    <MensagemDeResposta resposta={resposta} />
  </form>;
}
