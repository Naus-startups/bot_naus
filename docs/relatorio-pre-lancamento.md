# Relatório de segurança e testes antes do lançamento

28 de dezembro de 2026. Versão sem IA generativa para clientes reais.

**Conclusão:** o código está pronto para um teste controlado com o número da Meta. **Ainda não deve ser aberto a clientes**: faltam os pontos da secção 4. Nada foi publicado, nenhum commit foi feito e nenhuma mensagem foi enviada pela Meta.

## 1. As suas condições

| Condição | Como é garantida |
|---|---|
| Gemini gratuito só para testes fictícios | Só arranca em desenvolvimento simulado, e só mensagens do simulador chegam à IA |
| Sem Gemini com clientes reais | Em produção, a aplicação não arranca com `AI_PROVIDER=gemini` ou com uma chave Gemini definida |
| Sem faturação da Google | O nível pago está bloqueado no código. Nada foi alterado na conta Google |
| Sem troca automática de fornecedor | O fornecedor é fixado na configuração. Se falhar, respondem as mensagens programadas |
| Quotas e consumo | Mantidos e testados |
| Atendimento humano e respostas programadas | Mantidos, com as melhorias da secção 2 |
| Sem commits, pushes ou deploy | Nenhum foi feito |

## 2. O que mudou

- **Envio real** pela WhatsApp Cloud API, desligado por defeito. Exige configuração explícita de produção.
- **Painel da equipa** em `/inbox`. Antes só era possível responder por chamadas à API.
- **Pedidos que se perdiam:** em "Quero falar com uma pessoa" seguido de "por favor", só contava a última mensagem. Agora contam todas.
- **Áudios e imagens:** o cliente é informado de que não podem ser abertos. Se insistir, passa à equipa.
- **Falhas de envio:** a conversa passa à equipa em vez de ficar esquecida.
- **Eliminação de dados** de um contacto a pedido, pela API.
- **Dependências:** corrigidos 4 alertas de gravidade alta. Ficam zero conhecidos.
- **Imagem de produção** (Docker), sem segredos e sem privilégios de administrador.

## 3. Testes

| Teste | Resultado |
|---|---|
| Testes automáticos (48 unitários, 41 com base de dados e fila) | 89 em 89 |
| Arranque recusado com Gemini, chave Gemini, nível pago ou sem token da Meta | 4 em 4 |
| Assinatura da Meta inválida, token errado, acesso a ficheiros internos | Tudo recusado |
| 200 clientes, com a aplicação morta à força a meio e 30 eventos repetidos | 200 respostas, nenhuma perdida ou duplicada, 0 chamadas à IA |
| Tempo de confirmação à Meta | Mediana 131 ms, 95% abaixo de 327 ms (nesta máquina) |
| Números e textos de clientes nos registos do ensaio | Nenhum |
| Painel no Chrome, incluindo injeção de código por mensagem | 10 em 10 |

**Não testado:** envio real pela Meta (só com rede simulada), o servidor definitivo, HTTPS, cópias de segurança, e cargas maiores ou prolongadas.

## 4. Obrigatório antes de abrir a clientes

1. **Conta Meta:** preencher [checklist-meta.md](checklist-meta.md). O mais importante é saber onde o número é usado hoje e para onde aponta o Callback URL. O Naus-main também tem um webhook de WhatsApp; só um dos dois pode ficar com o número.
2. **Política de privacidade:** no Naus-main ainda é um rascunho, com prazo e data por definir, e não cobre este sistema. Precisa de revisão jurídica.
3. **Prazo de conservação:** as mensagens ficam guardadas sem limite. Depois de definir o prazo, falta programar a eliminação automática.
4. **Servidor:** escolher alojamento, com HTTPS, limite de pedidos, PostgreSQL e Redis privados e cópias de segurança com reposição testada.
5. **Vigilância:** um alerta externo sobre `/health` e alguém responsável por ele.
6. **Equipa:** definir quem tem o painel aberto e em que horário. O painel não envia avisos.
7. **Teste real:** com o número de teste da Meta e telemóveis da equipa.

## 5. Limitações aceitáveis para começar, se concordar

- Um só token para toda a equipa: não fica registado quem respondeu. Se alguém sair, é preciso trocá-lo.
- O painel não abre áudios, imagens nem ficheiros, e o contador só considera as 50 conversas mais recentes.
- Passadas 24 horas sem mensagem do cliente, a equipa não pode responder pelo sistema.
- Depois de apagar um contacto, podem restar cópias na fila até 7 dias, e nas cópias de segurança pelo prazo destas.
- Um envio de resultado incerto não é repetido, para não duplicar. Fica assinalado para a equipa confirmar.

## 6. Ordem proposta, cada passo com a sua autorização

1. Primeiro commit.
2. Publicar em modo simulado e repetir os testes no servidor.
3. Ligar o número de teste da Meta.
4. Ligar o número real, com a equipa a acompanhar.

**Para voltar atrás:** desligar as respostas automáticas ou o canal (ver README), ou repor o Callback URL anterior, que deve ser anotado antes da mudança.
