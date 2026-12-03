/**
 * Capa da porta única (`/entrar`): FlowFoods numa linha, com "Flow" escuro e "Foods" vermelho, e a assinatura BARNEY OS com
 * o "OS" na cápsula vermelha, tudo centralizado (referência visual v3 do login unificado).
 *
 * Mesma marca do cabeçalho do shell (`CabecalhoIdentidade`, decisão 535): as duas palavras saem da imagem oficial
 * transparente, recortadas pelo CSS, com a versão clara e a escura acompanhando o tema sem JS. O recorte mora em
 * `app/entrar/entrada.css` (o /entrar não carrega nada do shell) com os MESMOS números do shell, que um teste compara.
 * Nenhum arquivo de marca novo, nenhum pixel redesenhado.
 */
export function AssinaturaDaEntrada() {
  return (
    <div className="ff-entrada-assinatura" role="img" aria-label="FlowFoods · Barney OS">
      <span className="ff-entrada-logo" aria-hidden>
        {(['flow', 'foods'] as const).map((palavra) => (
          <span key={palavra} className={`ff-entrada-palavra ff-entrada-${palavra}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="ff-entrada-claro" src="/identidade/flowfoods-claro-transparente.png" alt="" width={1080} height={1080} />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="ff-entrada-escuro" src="/identidade/flowfoods-escuro-transparente.png" alt="" width={1080} height={1080} />
          </span>
        ))}
      </span>
      <span className="ff-entrada-os" aria-hidden>
        BARNEY <span>OS</span>
      </span>
    </div>
  );
}
