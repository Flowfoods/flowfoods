'use client';

import { useContext, useState } from 'react';
import { Campo, CAMPO } from '@/components/erp/ui/campos';
import { RodapeDoFiltro } from '@/components/erp/ui/filtros';
import { FecharFiltro } from '@/components/erp/ui/limpar-filtro';

type Conexoes = {
  /** A conexão escolhida para os arquivos é independente da marca das leituras. */
  conexao?: string;
  /** null em Teste. A origem vazia exige nova escolha se a autorização foi retirada. */
  leituras: { opcoes: { id: string; rotulo: string }[]; origem: string } | null;
};
const campo = `${CAMPO} min-w-0 max-w-full sm:!min-h-11`;

export function CamposDaConexaoFinancial({ mesmaLoja, conexao, leituras }: Conexoes & { mesmaLoja: boolean }) {
  // Só a consulta no servidor pode dizer quais marcas estão disponíveis na outra loja.
  if (!mesmaLoja) return leituras
    ? <p role="status" className="text-[13px] text-suave">Aplique a nova loja para consultar as origens disponíveis.</p>
    : null;
  return <>
    {conexao && <input type="hidden" name="conexao" value={conexao} />}
    {leituras && (leituras.opcoes.length > 0 || !leituras.origem
      ? <Campo id="financial-origem" rotulo="Marca ou conexão das leituras da API">
          <select id="financial-origem" name="fonteLeitura" required defaultValue={leituras.origem} className={campo}>
            {!leituras.origem && <option value="" disabled>Origem indisponível</option>}
            <option value="*">Todas as origens</option>
            {leituras.opcoes.map(o => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
          </select>
        </Campo>
      : conexao && <input type="hidden" name="fonteLeitura" value="*" />)}
  </>;
}

/** Dentro de BotaoFiltro, o rascunho só existe enquanto o diálogo está aberto. */
export function FiltroConferenciaFinancial({ base, lojas, loja, competencia, conexao, leituras, limparHref }: Conexoes & {
  base: string; lojas: { id: string; nome: string }[]; loja: string; competencia: string; limparHref?: string;
}) {
  const [escolha, setEscolha] = useState(loja);
  const fechar = useContext(FecharFiltro);
  return <form action={base} method="get" aria-label="Consultar financeiro por loja e competência" className="min-w-0"
    onSubmit={e => {
      const dados = new FormData(e.currentTarget);
      // Reaplicar o mesmo recorte mantém o histórico aberto e os arquivos ainda não enviados.
      if (dados.get('loja') === loja && dados.get('competencia') === competencia &&
          (!leituras || (dados.get('fonteLeitura') ?? '*') === leituras.origem)) {
        e.preventDefault();
        fechar?.();
      }
    }}>
    <div className="min-w-0 space-y-4 p-4">
      <Campo id="financial-loja" rotulo="Loja">
        <select id="financial-loja" name="loja" value={escolha} onChange={e => setEscolha(e.target.value)} required className={campo}>
          {lojas.map(l => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </select>
      </Campo>
      <Campo id="financial-competencia" rotulo="Competência">
        <input id="financial-competencia" name="competencia" type="month" defaultValue={competencia} required className={campo} />
      </Campo>
      <CamposDaConexaoFinancial mesmaLoja={escolha === loja} conexao={conexao} leituras={leituras} />
    </div>
    <RodapeDoFiltro limparHref={limparHref} />
  </form>;
}
