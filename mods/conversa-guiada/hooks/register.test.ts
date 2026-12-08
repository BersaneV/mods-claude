import { expect, test } from 'claude-code/testing'
import { LEMBRETE_CAPACIDADE, LEMBRETE_TERCEIRO, lembretes } from './register'

test('pedido de mensagem para terceiro pede a explicação antes', () => {
  expect(lembretes('oq eu mando pro Igor sobre o bucket?')).toEqual([LEMBRETE_TERCEIRO])
  expect(lembretes('responde o Davi dizendo que vamos mergear amanhã')).toEqual([LEMBRETE_TERCEIRO])
  expect(lembretes('posso enviar?')).toEqual([LEMBRETE_TERCEIRO])
})

test('pergunta de capacidade não vira ordem', () => {
  expect(lembretes('consegue corrigir esses pontos?')).toEqual([LEMBRETE_CAPACIDADE])
  expect(lembretes('vc consegue ver isso em hom?')).toEqual([LEMBRETE_CAPACIDADE])
})

test('ordens, aprovações e perguntas comuns passam sem nada', () => {
  expect(lembretes('pode começar')).toEqual([])
  expect(lembretes('corrija os pontos 1 e 2')).toEqual([])
  expect(lembretes('consegue corrigir os pontos 1 e 2. Pronto quando: testes verdes')).toEqual([])
  expect(lembretes('por que o integrador está com zero voos?')).toEqual([])
})
