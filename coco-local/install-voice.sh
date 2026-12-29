#!/bin/sh
# Instalación en la Mac. El servicio solo lee los modelos ya verificados.
set -eu
umask 077
root="$HOME/Hermes-Club/modelos"
dest="$root/whisper-small"
base=https://huggingface.co/Systran/faster-whisper-small/resolve/536b0662742c02347bc0e980a01041f333bce120
mkdir -p "$root"
check_model() {
  (cd "$1" && shasum -a 256 --check <<'CHECKSUMS'
b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828  config.json
fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab  tokenizer.json
34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913  vocabulary.txt
3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671  model.bin
CHECKSUMS
  )
}
if [ -d "$dest" ]; then
  check_model "$dest"
  exit 0
fi
stage=$(mktemp -d "$root/.whisper.XXXXXXXX")
for file in config.json tokenizer.json vocabulary.txt model.bin; do
  if [ "$#" -gt 0 ]; then
    cp "$1/$file" "$stage/$file"
  else
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 "$base/$file" -o "$stage/$file"
  fi
done
check_model "$stage"
mv "$stage" "$dest"
