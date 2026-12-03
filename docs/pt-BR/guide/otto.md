# Operando o Otto

O Otto reúne apresentação, Console, documentação e API na mesma origem: `https://otto.getcortexlabs.com`, `/dashboard`, `/docs` e `/api`. A instalação própria usa os mesmos caminhos no domínio escolhido. Esse é o endereço canônico pretendido; confira a hospedagem antes de conectar apps de produção.

## Primeira entrega

Crie a conta, confirme o e-mail e crie um workspace. O seletor troca entre workspaces; **Novo workspace**, logo abaixo desse seletor, permite criar outro. O responsável gerencia apps, acesso, chaves, tokens e armazenamento. Publicadores gerenciam entregas; leitores acompanham o workspace.

Cadastre o identificador e as plataformas do app. Em **Configurações → App e integrações**, registre a chave pública de releases, crie um token de publicação, escolha o canal e copie o `ota.config.json` gerado. A chave privada fica no ambiente de assinatura. O app confia na chave da release e na chave pública de entregas do Otto; nunca embarque o token de publicação.

Gere o binário da loja com seu fingerprint nativo. Use `ota-ns pack`, `ota-ns verify` e publique:

```sh
# Forneça OTTO_TOKEN pelo gerenciador de segredos ou ambiente do shell.
ota-ns publish --bundle ./dist-ota \
  --endpoint https://otto.getcortexlabs.com/api/publish --channel beta
```

O Console permite entregar, pausar, fazer rollback, ajustar o percentual por canal, comparar compatibilidade nativa e simular consultas. OTA compatível altera JavaScript e assets. Dependências nativas, permissões e mudanças no contrato exigem outro binário na loja.

## Instalações observadas

**Atividade → Instalações** mostra a última versão em execução informada, confirmação de início, próxima release preparada, falha recente e último contato. As contagens usam referências vistas no período escolhido, com retenção de 30 dias e limite de 10.000 por app. Não são pessoas nem toda a base instalada, e não comprovam saúde contínua. Relatos anônimos seguem no livro de entregas.

Para habilitar, persista um UUID aleatório no app e passe como `installId`. Use uma identidade separada por app; nunca e-mail, identificador de publicidade ou hardware. Com os tipos de plataforma do NativeScript disponíveis:

```ts
import { ApplicationSettings, isAndroid } from '@nativescript/core';
import { createOtaUpdates } from '@getcortexlabs/ota-nativescript';

let installId = ApplicationSettings.getString('otto.installation');
if (!installId) {
  installId = isAndroid ? java.util.UUID.randomUUID().toString() : NSUUID.UUID().UUIDString;
  ApplicationSettings.setString('otto.installation', installId);
}
const updates = createOtaUpdates({ installId });
// Use esta instância para markReady(), checkAndStage() e eventos.
```

O Otto deriva uma referência HMAC por app/plataforma e guarda essa referência, não o ID original. Reinstalação ou restauração de dados podem alterar a identidade. Relatos fora de ordem ficam no histórico sem substituir um estado mais recente. Release preparada ainda não é adoção. Recuperações carregam a data em que aconteceram no código nativo, mesmo se relatadas depois.

As extensões de identidade nos eventos exigem uma versão do SDK que as contenha. Versões antigas podem enviar `installId` só nas consultas e continuar anônimas nos eventos. O formato assinado de manifestos e diretivas não mudou.

## Proteção das entregas

**Configurações → Proteção das entregas** começa desligada. Escolha uma janela, percentual de falhas e pelo menos três referências afetadas. Só entram referências distintas que receberam a mesma sequência ativa e relataram dentro da janela. Reenvios não multiplicam a amostra. Eventos anônimos ou de sequências antigas não acionam pausa.

A pausa automática é uma opção separada, confirmada pelo nome do app. Relatos públicos dos clientes não são atestados: o sinal é de melhor esforço, sem resistência a identidades falsas. Pausar interrompe novas diretivas; não apaga pacotes já preparados. Revise antes de retomar manualmente.

**Atividade → Alertas** exibe os últimos 100 alertas, retidos por 90 dias até o limite de 1.000 por app. Marcar como visto registra a revisão e não retoma a entrega. O e-mail é opcional e inscreve apenas o responsável confirmado que salva a configuração. Falhas de envio têm até cinco tentativas com intervalos crescentes. “Aceito pelo transporte” não comprova chegada à caixa de entrada.

## Armazenamento e retirada

**Configurações → Armazenamento de releases** permite fixar, retirar, restaurar e limpar artefatos. Rotas continuam protegidas quando pausadas ou em canais arquivados. Versões observadas em execução, confirmadas, preparadas e de recuperação também ficam protegidas.

Retirar impede novo despacho e republicação. Limpar exige 30 dias desde a retirada, expiração da proteção de 30 dias da última oferta/download, ausência de referências e um plano conferido novamente pelo servidor. Fixe versões necessárias a clientes que passam mais tempo offline: observações não cobrem todos os aparelhos desconectados.

A limpeza exclui os bytes e libera a cota do workspace, preservando manifesto, ID imutável e auditoria. Um ID limpo não pode ser republicado; downloads retornam HTTP 410 e não há restauração. O SQLite pode reutilizar páginas sem reduzir o arquivo imediatamente. Fingerprints nativos só podem ser excluídos sem referência de pacote/instalação e sem fixação.

## Aceitação da hospedagem

Execute um servidor Node com volume SQLite local persistente atrás de HTTPS. Use o backup online do SQLite, não uma cópia isolada do banco com WAL ativo. Valide a restauração em outro diretório antes de atualizar. Não exponha dados nem credenciais no diretório público.

Configure `OTTO_ORIGIN`, `OTTO_DATA_DIR`, SMTP transacional e a lista de administradores com e-mail confirmado. O repositório privado inclui contêiner, backup e verificações de ambiente. `OTTO_MAIL_MODE=file` é uma caixa local exclusiva de loopback, não envio de produção.

Antes de considerar o serviço hospedado pronto, valide HTTPS/origem, persistência após reinício, e-mails reais de confirmação/recuperação/convite, publicação pela CLI, consultas assinadas, abertura a frio em iOS/Android e os relatos correspondentes no Console. A suíte local não comprova DNS, TLS, chegada à caixa de entrada nem a rotina de backup do servidor.
