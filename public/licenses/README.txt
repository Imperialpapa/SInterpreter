수어로: 이 앱에 들어 있는 다른 사람의 자료와 사용 조건

1. 수어 낱말과 손 모양 설명
   국립국어원 '한국수어사전' 자료, 공공데이터포털 15135637 (이용허락범위 제한 없음)
   https://www.data.go.kr/data/15135637/fileData.do
   바꾼 점: 낱말과 설명 글을 앱에서 찾기 쉬운 모양으로 다시 묶었습니다.
   아바타의 동작은 이 설명 글만 읽고 새로 만든 초안이며, 국립국어원이나 농인이 확인한 것이 아닙니다.
   사전의 수어 영상(CC BY-NC-ND)은 이 앱에 들어 있지 않고, 사전 누리집으로 가는 연결만 있습니다.

2. 글꼴 'KoddiUD 온고딕'
   저작권: 한국장애인개발원(KODDI)  https://www.koddi.or.kr/ud/sub1_2
   파일을 받은 곳: https://github.com/hyunbinseo/koddiud-ongothic
   글꼴 파일을 고치지 않고 그대로 담았습니다. 권리자가 밝힌 조건은 다음과 같습니다.
   "KoddiUD 온고딕 서체는 상업적, 비상업적 디자인 및 2차 저작물 등에 자유롭게 사용할 수 있으나
    서체 자체를 판매, 유통하여 이익을 취하는 상업적 이용은 금지하고 있습니다.
    서체 파일의 데이터 수정을 통한 디자인 변형, 수정, 개작하여 사용하는 것을 제한하며
    KoddiUD 온고딕의 디자인 가치가 훼손되지 않는 범위 내에서 다양하게 사용해주시기 바랍니다."

3. 아바타
   '사람 같은 여성'
     얼굴, 머리, 옷: Microsoft Rocketbox (MIT, MIT.txt)
       https://github.com/microsoft/Microsoft-Rocketbox
       glTF로 바꾼 파일: rocketbox-threejs (MIT, MIT.txt)  https://github.com/ch-bas/rocketbox-threejs
     뼈대, 팔, 손: MakeHuman MPFB로 만든 사람 모형, met4citizen/TalkingHead 저장소에서 받음 (CC0)
       https://github.com/met4citizen/TalkingHead
     바꾼 점: 두 모형을 하나로 합치고, 손이 또렷하게 보이도록 옷을 어두운 색으로 바꾸고 살색을 맞췄으며, 파일을 줄였습니다.
   '그림 같은 모습'
     위와 같은 MakeHuman MPFB 사람 모형 (CC0)
     바꾼 점: 수어가 잘 보이도록 옷을 무늬 없이 바꾸고 머리와 눈썹을 고쳤으며, 파일을 줄였습니다.

4. 음성 인식
   모델: OpenAI Whisper base (MIT, MIT.txt), ONNX 변환본 onnx-community/whisper-base
     https://github.com/openai/whisper   https://huggingface.co/onnx-community/whisper-base
   실행: Transformers.js, Tokenizers.js (Hugging Face, Apache-2.0.txt), Jinja (MIT.txt)
     https://github.com/huggingface/transformers.js
   계산: ONNX Runtime Web (MIT.txt, onnxruntime-ThirdPartyNotices.txt)
     https://github.com/microsoft/onnxruntime

5. 손과 몸의 움직임 읽기
   Google MediaPipe Tasks Vision, Holistic Landmarker 모델
   (Apache-2.0.txt, mediapipe-utf-LICENSE.txt, mediapipe-NOTICE.txt)
   https://github.com/google-ai-edge/mediapipe
   MediaPipe에는 사용 통계를 Google로 보내는 기능이 있으나, 이 앱은 바깥으로 나가는 연결을 모두 막아 두어 보내지 않습니다.

6. 한국어 문장 분석
   garu-ko, Copyright 2026 Yongjin Cho (Apache-2.0.txt, garu-ko/NOTICE.txt)
   https://github.com/ongjin/garu
   사전 자료: 국립국어원 한국어기초사전과 우리말샘(CC BY-SA 2.0 KR), mecab-ko-dic(Apache-2.0)
   (garu-ko/DICTIONARY-NOTICE.txt, garu-ko/CC-BY-SA-2.0-KR.txt, garu-ko/bulk-provenance.json,
    garu-ko/MeCab-AUTHORS.txt, garu-ko/MeCab-CONTRIBUTORS.txt)

7. 화면과 영상
   React (MIT.txt), three.js와 meshoptimizer (MIT.txt)
   Mediabunny (MPL-2.0.txt), 고치지 않고 썼습니다. 소스: https://github.com/Vanilagy/mediabunny
