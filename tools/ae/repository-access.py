#!/usr/bin/env python3
"""Acceso AE sin claves locales: HTTPS heredado y publicación por conector."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import socket
import subprocess
import sys
import zipfile

URL = 'https://github.com/lingora-labs/lingora.git'
BRANCHES = ('ae/7-7-sarah-p-gate-offline',
            'ae/7-7-sol-6-1-evaluation-gemini-native-lab')

def environment():
    env = os.environ.copy()
    # Heredar únicamente el proxy autorizado por el entorno; no inventar rutas.
    for key in ('http_proxy', 'https_proxy', 'no_proxy'):
        if key not in env and key.upper() in env:
            env[key] = env[key.upper()]
    return env

def run(*args, cwd=None):
    result = subprocess.run(args, cwd=cwd, env=environment(), capture_output=True,
                            text=True, timeout=120)
    if result.returncode:
        # No reproducir stderr: podría incluir URLs privadas del entorno.
        raise RuntimeError(f'{args[0]} terminó con código {result.returncode}')
    return result.stdout.strip()

def check():
    dns = {}
    for host in ('github.com', 'api.github.com'):
        try:
            socket.getaddrinfo(host, 443)
            dns[host] = True
        except OSError:
            dns[host] = False
    refs = run('git', 'ls-remote', URL, *('refs/heads/' + b for b in BRANCHES))
    found = {line.split('\t')[1]: line.split('\t')[0] for line in refs.splitlines()}
    if len(found) != len(BRANCHES):
        raise RuntimeError('No se verificaron las dos ramas autorizadas')
    return {'direct_dns': dns, 'https_git': True, 'refs': found,
            'proxy_present': bool(environment().get('https_proxy')),
            'write_auth': 'GitHub connector; no token exported to shell'}

def inspect_zip(path, expected):
    raw = Path(path).read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if digest != expected.removeprefix('sha256:'):
        raise ValueError('SHA-256 del artefacto no coincide')
    with zipfile.ZipFile(path) as archive:
        if archive.testzip() is not None:
            raise ValueError('CRC del artefacto no coincide')
        entries = archive.infolist()
        if sum(x.file_size for x in entries) > 64 * 1024 * 1024:
            raise ValueError('Artefacto mayor de 64 MiB descomprimido')
        for entry in entries:
            p = PurePosixPath(entry.filename)
            if p.is_absolute() or '..' in p.parts or '\\' in entry.filename:
                raise ValueError('Ruta insegura en el artefacto')
        # Procesamiento en memoria: nunca extraer ejecutables ni secretos.
        return {'sha256': digest, 'bytes': len(raw),
                'entries': [{'name': x.filename, 'bytes': x.file_size,
                             'sha256': hashlib.sha256(archive.read(x)).hexdigest()}
                            for x in entries]}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    sub.add_parser('check')
    clone = sub.add_parser('clone')
    clone.add_argument('--branch', choices=BRANCHES, required=True)
    clone.add_argument('--destination', required=True)
    artifact = sub.add_parser('artifact')
    artifact.add_argument('path')
    artifact.add_argument('--sha256', required=True)
    args = parser.parse_args()
    if args.command == 'check':
        result = check()
    elif args.command == 'clone':
        run('git', 'clone', '--single-branch', '--branch', args.branch,
            URL, args.destination)
        result = {'branch': args.branch, 'commit': run('git', 'rev-parse', 'HEAD',
                  cwd=args.destination)}
    else:
        result = inspect_zip(args.path, args.sha256)
    print(json.dumps(result, indent=2))

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print(json.dumps({'error_type': type(exc).__name__,
                          'message': 'Acceso no validado; revisar red o entrada sin exportar secretos'}))
        sys.exit(1)
