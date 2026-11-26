#!/bin/zsh
set -eu
cd "${0:A:h}"
if [[ ! -x .venv/bin/python ]]; then
  echo '먼저 README의 설치 단계로 프로젝트 가상환경을 만들어 주세요.'
  exit 1
fi
echo "Music Analysis Lab · http://127.0.0.1:8765"
exec .venv/bin/python app.py --port 8765
