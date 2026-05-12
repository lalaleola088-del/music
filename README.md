# Korean Lavalink Music Bot

## 구조

```txt
musicbot/
├─ src/
│  └─ index.js
├─ package.json
├─ .env.example
├─ Dockerfile
└─ fly.toml
```

## 사용법

1. `.env.example` 파일 이름을 `.env`로 바꾸기
2. DISCORD_TOKEN, CLIENT_ID, LAVALINK 정보를 넣기
3. GitHub에 업로드
4. Fly.io에 봇 배포
5. Railway에 Lavalink 배포

## 명령어

```txt
/노래채널생성
```

## 기능

- 음악 전용 채널 생성
- 영구 음악 임베드 생성
- 음악 채널에 노래 이름/링크 입력 시 자동 재생
- 입력 메시지 자동 삭제
- Lavalink 사용
- 스킵 / 정지 / 일시정지 / 대기열 버튼
- 대기열은 누른 사람만 보임
- 대기열 삭제
- 대기열 섞기
- 자동재생 ON/OFF
- 유저가 음성채널에서 나가면 10초 뒤 봇 퇴장
