#!/usr/bin/env python3
"""Testes da Infraestrutura com processos reais: python3 -I infra/teste_registro.py"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'registro.py')


def gravar(arquivo, itens, alocar=True):
    args = [sys.executable, '-I', SCRIPT, 'acrescentar', arquivo] + (['--alocar'] if alocar else [])
    return subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True), json.dumps(itens)


def linhas(arquivo):
    with open(arquivo, encoding='utf-8') as f:
        return [json.loads(l) for l in f.read().splitlines()]


class Registro(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.arq = os.path.join(self.dir, '.planning', 'decisoes.jsonl')

    def rodar_juntos(self, lotes):
        # Cada processo sobe e espera no stdin; soltar todos juntos faz disputarem a trava ao mesmo tempo.
        procs = [gravar(self.arq, lote) for lote in lotes]
        for p, entrada in procs:
            p.stdin.write(entrada)
        for p, _ in procs:
            p.stdin.close()
        saidas = [(p.stdout.read(), p.stderr.read(), p.wait()) for p, _ in procs]
        for p, _ in procs:
            p.stdout.close()
            p.stderr.close()
        for out, err, codigo in saidas:
            self.assertEqual(codigo, 0, err)
        return [json.loads(out) for out, _, _ in saidas]

    def test_duas_gravacoes_simultaneas_sem_perda(self):
        ids = self.rodar_juntos([[{'regra': 'a'}], [{'regra': 'b'}]])
        self.assertEqual(sorted(i for lote in ids for i in lote), ['DEC-0001', 'DEC-0002'])
        self.assertEqual(sorted(l['regra'] for l in linhas(self.arq)), ['a', 'b'])

    def test_sete_sessoes_trinta_gravacoes_cada(self):
        for rodada in range(30):
            self.rodar_juntos([[{'regra': f's{s}-r{rodada}'}] for s in range(7)])
        todas = linhas(self.arq)
        self.assertEqual(len(todas), 210)
        self.assertEqual(sorted(l['id'] for l in todas), ['DEC-%04d' % n for n in range(1, 211)])
        self.assertEqual(len({l['regra'] for l in todas}), 210)

    def test_so_acrescenta_nunca_reescreve(self):
        self.rodar_juntos([[{'regra': 'a'}]])
        with open(self.arq, 'rb') as f:
            antes = f.read()
        inode = os.stat(self.arq).st_ino
        leitor = open(self.arq, 'rb')  # um descritor aberto antes precisa ver o acréscimo: troca de arquivo o deixaria no antigo
        with open(self.arq, 'ab') as f:
            f.write(b'{"id":"DEC-0007","regra":"sem quebra"}')  # linha final sem \n, escrita por fora
        self.rodar_juntos([[{'regra': 'b'}, {'id': 'DEC-0001', 'estado': 'superada'}]])
        with open(self.arq, 'rb') as f:
            depois = f.read()
        self.assertTrue(depois.startswith(antes))
        self.assertEqual(os.stat(self.arq).st_ino, inode)
        self.assertEqual(leitor.read(), depois)
        leitor.close()
        self.assertEqual([l['id'] for l in linhas(self.arq)], ['DEC-0001', 'DEC-0007', 'DEC-0008', 'DEC-0001'])
        self.assertEqual(list(linhas(self.arq)[2].keys())[0], 'id')

    def test_revisao_concorrente_nao_ressuscita_superada(self):
        for rodada in range(20):
            self.setUp()
            self.rodar_juntos([[{'regra': 'a', 'estado': 'vigente'}]])
            procs = [gravar(self.arq, [{'id': 'DEC-0001', '__esperado': {'estado': 'vigente'}, '__muda': m}])
                     for m in ({'estado': 'superada', 'revisao': '2026-12-04'}, {'estado': 'vigente', 'revisao': '2026-12-04'})]
            for p, entrada in procs:
                p.stdin.write(entrada)
            for p, _ in procs:
                p.stdin.close()
            codigos = [(p.wait(), p.stderr.read()) for p, _ in procs]
            for p, _ in procs:
                p.stdout.close()
                p.stderr.close()
            todas = linhas(self.arq)
            self.assertEqual(todas[-1]['estado'], 'superada', (rodada, codigos))
            depois = todas[[l['estado'] for l in todas].index('superada'):]
            self.assertTrue(all(l['estado'] == 'superada' for l in depois))
            for codigo, err in codigos:
                self.assertTrue(codigo == 0 or 'conflito' in err, err)

    def test_troca_em_id_inexistente_nao_grava_nada(self):
        self.rodar_juntos([[{'regra': 'a', 'estado': 'vigente'}]])
        p, entrada = gravar(self.arq, [{'regra': 'nova'}, {'id': 'DEC-0042', '__esperado': {}, '__muda': {'estado': 'superada'}}])
        _, err = p.communicate(entrada)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn('conflito', err)
        self.assertEqual(len(linhas(self.arq)), 1)

    def test_troca_real_recusa_revisao_de_superada(self):
        self.rodar_juntos([[{'regra': 'a', 'estado': 'vigente'}]])
        self.rodar_juntos([[{'id': 'DEC-0001', '__esperado': {'estado': 'vigente'}, '__muda': {'estado': 'superada'}}]])
        p, entrada = gravar(self.arq, [{'id': 'DEC-0001', '__esperado': {'estado': 'vigente'}, '__muda': {'estado': 'vigente', 'revisao': 'x'}}])
        _, err = p.communicate(entrada)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn('conflito', err)
        self.assertEqual(linhas(self.arq)[-1]['estado'], 'superada')

    def nota(self, comando, extra, entrada=None):
        nota = os.path.join(self.dir, '.planning', 'passagem.json')
        r = subprocess.run([sys.executable, '-I', SCRIPT, comando, nota, extra], input=entrada, capture_output=True, text=True)
        return r, nota

    def test_nota_nao_sobrescreve_pendente_e_so_apaga_versao_conferida(self):
        r, nota = self.nota('nota-gravar', 's1', json.dumps({'sessao': 's1', 'gravadaEm': 1, 'objetivo': 'a'}))
        self.assertEqual(r.returncode, 0, r.stderr)
        r, _ = self.nota('nota-gravar', 's1', json.dumps({'sessao': 's1', 'gravadaEm': 2, 'objetivo': 'b'}))  # a autora atualiza
        self.assertEqual(r.returncode, 0, r.stderr)
        r, _ = self.nota('nota-gravar', 's2', json.dumps({'sessao': 's2', 'gravadaEm': 3, 'objetivo': 'c'}))  # outra sessão: recusa
        self.assertIn('conflito', r.stderr)
        r, _ = self.nota('nota-apagar', '1')  # a sucessora conferiu a versão antiga: não apaga a nova
        self.assertIn('conflito', r.stderr)
        self.assertEqual(json.load(open(nota))['objetivo'], 'b')
        r, _ = self.nota('nota-apagar', '2')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(os.path.exists(nota))

    def test_duas_notas_simultaneas_uma_so_vence(self):
        nota = os.path.join(self.dir, '.planning', 'passagem.json')
        procs = [subprocess.Popen([sys.executable, '-I', SCRIPT, 'nota-gravar', nota, s], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for s in ('s1', 's2')]
        for i, p in enumerate(procs):
            p.stdin.write(json.dumps({'sessao': 's%d' % (i + 1), 'gravadaEm': i}))
        for p in procs:
            p.stdin.close()
        codigos = []
        for p in procs:
            codigos.append(p.wait())
            p.stdout.close()
            p.stderr.close()
        self.assertEqual(sorted(codigos), [0, 1])
        vencedora = 's1' if codigos[0] == 0 else 's2'
        self.assertEqual(json.load(open(nota))['sessao'], vencedora)

    def test_sem_alocar_e_apagar(self):
        uso = os.path.join(self.dir, '.planning', 'uso-decisoes.jsonl')
        for c in [{'DEC-0001': 2}, {'DEC-0001': 1, 'DEC-0002': 1}]:
            p, entrada = gravar(uso, [{'citacoes': c}], alocar=False)
            p.communicate(entrada)
        soma = subprocess.run([sys.executable, '-I', SCRIPT, 'uso', uso], capture_output=True, text=True)
        self.assertEqual(json.loads(soma.stdout), {'DEC-0001': 3, 'DEC-0002': 1})
        subprocess.run([sys.executable, '-I', SCRIPT, 'apagar', uso], check=True)
        self.assertFalse(os.path.exists(uso))


if __name__ == '__main__':
    unittest.main(verbosity=2)
