#!/usr/bin/env python3
"""Camada: Infraestrutura do mod registro-decisoes.

acrescentar <arquivo> [--alocar]  lê uma lista JSON no stdin e acrescenta uma linha por item,
                                  numa escrita só (O_APPEND) e sob trava exclusiva (fcntl) em
                                  <arquivo>.lock; com --alocar, dá DEC-NNNN aos itens sem id.
                                  Item {id, __esperado, __muda} é troca condicional: vira a última
                                  linha do id com __muda aplicado, ou recusa o lote inteiro (saída 1,
                                  "conflito: ...") se o estado mudou. Imprime os ids em JSON.
                                  Nunca reescreve o arquivo.
nota-gravar <arquivo> <sessao>    grava a nota do stdin sob trava, trocando o arquivo de uma vez (os.replace);
                                  recusa ("conflito: ...") se há nota pendente de outra sessão.
nota-apagar <arquivo> <gravadaEm> apaga a nota sob trava só se ainda for a versão conferida.
apagar <arquivo>                  remove o arquivo, se existir.
uso <arquivo>                     soma as citações por id de um uso-decisoes.jsonl.
"""
import fcntl
import json
import os
import re
import sys


def trocar(dados, item):
    """Troca condicional sob a trava: a última linha do id, com __muda aplicado, se ainda bater com __esperado."""
    ultima = None
    for linha in dados.decode('utf-8', 'replace').splitlines():
        try:
            r = json.loads(linha)
        except ValueError:
            continue
        if isinstance(r, dict) and r.get('id') == item['id']:
            ultima = r
    if ultima is None:
        sys.exit('conflito: %s não existe no registro' % item['id'])
    for campo, valor in item.get('__esperado', {}).items():
        if ultima.get(campo) != valor:
            sys.exit('conflito: %s mudou em outra sessão (%s agora é %r); releia o registro' % (item['id'], campo, ultima.get(campo)))
    return {**ultima, **item['__muda']}


def acrescentar(arquivo, alocar):
    itens = json.load(sys.stdin)
    os.makedirs(os.path.dirname(arquivo) or '.', exist_ok=True)
    with open(arquivo + '.lock', 'a') as trava:
        fcntl.flock(trava, fcntl.LOCK_EX)
        dados = b''
        if os.path.exists(arquivo):
            with open(arquivo, 'rb') as f:
                dados = f.read()
        maior = max((int(n) for n in re.findall(rb'"id"\s*:\s*"DEC-(\d{4,})"', dados)), default=0)
        ids, linhas = [], []
        for item in itens:
            if '__muda' in item:
                item = trocar(dados, item)
            elif alocar and not item.get('id'):
                maior += 1
                item = {'id': 'DEC-%04d' % maior, **item}
            ids.append(item.get('id'))
            linhas.append(json.dumps(item, ensure_ascii=False, separators=(',', ':')))
        quebra = '\n' if dados and not dados.endswith(b'\n') else ''
        bloco = (quebra + '\n'.join(linhas) + '\n').encode('utf-8')
        fd = os.open(arquivo, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o644)
        try:
            while bloco:
                bloco = bloco[os.write(fd, bloco):]
            os.fsync(fd)
        finally:
            os.close(fd)
    print(json.dumps(ids))


def _nota_atual(arquivo):
    if not os.path.exists(arquivo):
        return None
    with open(arquivo, encoding='utf-8') as f:
        try:
            nota = json.load(f)
        except ValueError:
            return {}
    return nota if isinstance(nota, dict) else {}


def nota_gravar(arquivo, sessao):
    nota = json.load(sys.stdin)
    os.makedirs(os.path.dirname(arquivo) or '.', exist_ok=True)
    with open(arquivo + '.lock', 'a') as trava:
        fcntl.flock(trava, fcntl.LOCK_EX)
        atual = _nota_atual(arquivo)
        if atual is not None and atual.get('sessao') != sessao:
            sys.exit('conflito: há nota pendente da sessão %s ainda sem leitura confirmada' % atual.get('sessao', '(ilegível)'))
        temp = arquivo + '.tmp'
        with open(temp, 'w', encoding='utf-8') as f:
            json.dump(nota, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp, arquivo)  # a nota é temporária e substituível; o registro de decisões nunca passa por aqui


def nota_apagar(arquivo, gravada_em):
    with open(arquivo + '.lock', 'a') as trava:
        fcntl.flock(trava, fcntl.LOCK_EX)
        atual = _nota_atual(arquivo)
        if atual is None:
            sys.exit('conflito: a nota já não existe')
        if str(atual.get('gravadaEm')) != gravada_em:
            sys.exit('conflito: a nota foi regravada depois da leitura; releia a nota nova')
        os.remove(arquivo)


def uso(arquivo):
    total = {}
    with open(arquivo, encoding='utf-8') as f:
        for linha in f:
            if linha.strip():
                for dec, n in json.loads(linha).get('citacoes', {}).items():
                    total[dec] = total.get(dec, 0) + n
    print(json.dumps(dict(sorted(total.items())), ensure_ascii=False))


if __name__ == '__main__':
    comando, alvo = sys.argv[1], sys.argv[2]
    if comando == 'acrescentar':
        acrescentar(alvo, '--alocar' in sys.argv[3:])
    elif comando == 'nota-gravar':
        nota_gravar(alvo, sys.argv[3])
    elif comando == 'nota-apagar':
        nota_apagar(alvo, sys.argv[3])
    elif comando == 'apagar':
        if os.path.exists(alvo):
            os.remove(alvo)
    elif comando == 'uso':
        uso(alvo)
    else:
        sys.exit('comando desconhecido: ' + comando)
