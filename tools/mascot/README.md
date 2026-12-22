# 수달이 그림 만들기

1. **모델** `otter.glb`: Tripo AI(Studio)에서 글로 기준 그림을 만들고(Nano Banana), 그 그림으로 3D 모델(H3.5)을 만들었다.
2. **움직임·표정·소품** `render.py`: Blender 로 모델을 움직여 PNG 로 뽑는다. 눈·입·목도리·책가방·학사모·왕관은 이 스크립트가 만들어 얹는다.
3. **묶기** `pack.py`: PNG 를 움직이는 WebP 로 묶고 앱 아이콘도 만든다.

```bash
BL="/c/Program Files/Blender Foundation/Blender 5.2/blender.exe"
"$BL" -b -P tools/mascot/render.py -- /tmp/t all 1 test                      # 시험: 기분마다 한 장
MASCOT_SAMPLES=8 "$BL" -b -P tools/mascot/render.py -- /tmp/f all all        # 전체 (10분쯤)
MASCOT_SAMPLES=32 MASCOT_SIZE=1024 "$BL" -b -P tools/mascot/render.py -- /tmp/big happy 1 test
python tools/mascot/pack.py /tmp/f /tmp/big/test_happy_1.png
```

- 자세는 `render.py` 의 `pose()`, 단계별 크기는 `GROW`, 색은 `M` 에서 바꾼다.
- 그림을 새로 뽑으면 `js/mascot.js` 의 `VERSION` 을 1 올린다.
