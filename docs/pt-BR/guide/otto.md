# Operando o Otto

O Otto reúne apresentação, Console, documentação e API na mesma origem: `https://otto.getcortexlabs.com`, `/dashboard`, `/docs` e `/api`. A instalação própria usa os mesmos caminhos no domínio escolhido. Esse é o endereço canônico pretendido; confira a hospedagem antes de conectar apps de produção.

## Primeira entrega

Crie a conta, confirme o e-mail e crie um workspace. O seletor troca entre workspaces; **Novo workspace**, logo abaixo desse seletor, permite criar outro. O responsável gerencia apps, acesso, chaves, tokens e armazenamento. Publicadores gerenciam entregas; leitores acompanham o workspace.

Cadastre o identificador e as plataformas do app. Em **Configurações → App e integrações**, registre a chave pública de releases, crie um token de publicação, escolha o canal e copie o `otto.config.json` gerado. A chave privada fica no ambiente de assinatura. O app confia na chave da release e na chave pública de entregas do Otto; nunca embarque o token de publicação.

Gere o binário da loja com seu fingerprint nativo. Use `otto pack`, `otto verify` e publique:

```sh
# Forneça OTTO_TOKEN pelo gerenciador de segredos ou ambiente do shell.
otto publish --bundle ./dist-otto \
  --endpoint https://otto.getcortexlabs.com/api/publish --channel beta
```

O Console permite entregar, pausar, fazer rollback, ajustar o percentual por canal, comparar compatibilidade nativa e simular consultas. OTA compatível altera JavaScript e assets. Dependências nativas, permissões e mudanças no contrato exigem outro binário na loja.

## Instalações observadas

**Atividade → Instalações** mostra a última versão em execução informada, confirmação de início, próxima release preparada, falha recente e último contato. As contagens usam referências vistas no período escolhido, com retenção de 30 dias e limite de 10.000 por app. Não são pessoas nem toda a base instalada, e não comprovam saúde contínua. Relatos anônimos seguem no livro de entregas.

Para habilitar, persista um UUID aleatório no app e passe como `installId`. Use uma identidade separada por app; nunca e-mail, identificador de publicidade ou hardware. Com os tipos de plataforma do NativeScript disponíveis:

```ts
import { ApplicationSettings, isAndroid } from '@nativescript/core';
import { createOttoUpdates } from '@getcortexlabs/otto-nativescript';

let installId = ApplicationSettings.getString('otto.installation');
if (!installId) {
  installId = isAndroid ? java.util.UUID.randomUUID().toString() : NSUUID.UUID().UUIDString;
  ApplicationSettings.setString('otto.installation', installId);
}
const updates = createOttoUpdates({ installId });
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

Para o serviço hospedado no Orbit, configure `DATABASE_URL` com um banco **PostgreSQL persistente** dedicado. O Otto armazena nele contas, workspaces, sessões, chaves de assinatura, manifestos, bytes dos pacotes e relatos. O contêiner da aplicação pode ser substituído sem manter um volume local. Uma conexão PostgreSQL inválida ou indisponível nunca faz o serviço voltar a um SQLite vazio; a verificação de prontidão retorna HTTP 503.

Mantenha `OTTO_ORIGIN`, SMTP transacional e a lista de administradores com e-mail confirmado. Comece com uma réplica da aplicação. O serviço cria o schema PostgreSQL em uma transação protegida contra migrações simultâneas. Use o backup do provedor ou `pg_dump` e teste a restauração em outro banco. O PostgreSQL também precisa de armazenamento durável e política de backup próprios.

A seleção do banco é uma configuração do servidor: o SDK NativeScript continua usando a mesma API HTTP e não recebe credenciais do banco. O SQLite é o padrão para desenvolvimento local; configure `DATABASE_URL` se quiser usar PostgreSQL também nesse ambiente. O SQLite continua disponível para hospedagem própria explícita. Em produção, exige `OTTO_DATABASE=sqlite`, `OTTO_DATA_DIR` absoluto e um volume persistente com permissão de escrita. Use um servidor Node, backup online do SQLite e teste de restauração; não copie apenas o arquivo de um banco com WAL ativo. `OTTO_MAIL_MODE=file` é uma caixa local exclusiva de loopback, não envio de produção.

Para transferir dados existentes, pare as escritas e execute `npm run db:import-sqlite -- /backups/otto.sqlite` no repositório privado com `DATABASE_URL` apontando para um destino vazio. O importador aceita SQLite no schema v4, preserva IDs, chaves e arquivos, e desfaz a importação em caso de falha sem alterar a origem. Confira login e downloads antes de retomar as escritas. A troca de banco não recupera dados já perdidos sem o arquivo original ou um backup. Os comandos de deploy, importação e backup ficam no repositório privado do Otto.

Antes de considerar o serviço hospedado pronto, valide HTTPS/origem, persistência após reinício, e-mails reais de confirmação/recuperação/convite, publicação pela CLI, consultas assinadas, abertura a frio em iOS/Android e os relatos correspondentes no Console. A suíte local não comprova DNS, TLS, chegada à caixa de entrada nem a rotina de backup do servidor.
