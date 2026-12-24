# Metrository

> 모든 저장소에는 저마다의 세계가 있어요.

[English](README.md)

![Metrository가 그린 Metrository 저장소 노선도](assets/metrository_img.png)

**바로가기:** [https://siria22.github.io/Metrository/](https://siria22.github.io/Metrository/)

## :: About Project ::

Metrository는 공개 GitHub 저장소를 브라우저에서 읽어 파일 사이의 의존 관계를 지하철 노선도로 그려요. 역은 파일 하나이고, 노선은 서로 이어진 파일 묶음을 잇는 선이에요. 두 노선 이상과 이어진 파일은 환승역이 돼요.

노선도 옆 아이덴티티 카드는 저장소를 네 칸으로 요약해요. 엄격하고 공신력 있는 구분은 아니니, 재미로만 봐주세요.

- 유형: 노선이 얽힌 모양이에요. 
- 도시 구성: 노선 묶음들이 몇 개이고 어떻게 이어졌는지예요.
- 규모: 저장소의 규모예요.
- 복잡도: 실제 지하철 노선망과 비교한 복잡도예요. 비교 대상 노선도 이미지는 특징만 간소화하여 그렸기 때문에, 실제 노선과는 차이가 있어요.

## :: How to Use ::

- `owner/repo`나 GitHub 저장소 주소를 넣고 **노선도 만들기**를 눌러요.
- **노선도 설정**에서 노선도를 다듬어요. 프리셋(간단히, 보통, 자세히), 노선 수와 역 수, 종이 vs 밤 테마를 고를 수 있어요.
- **내려받기**를 누르면 노선도를 SVG나 PNG로 받을 수 있어요. 
  - 아이덴티티 카드와 QR을 함께 넣은 2400×3600 포스터로도 받을 수 있어요. 
  - 공유 링크를 복사하거나 X, Facebook에 공유할 수도 있어요.
- **성장 보기**를 누르고 커밋을 2개에서 12개까지 고르면 노선도가 시간에 따라 어떻게 바뀌었는지 볼 수 있어요.

지원 언어: TypeScript, JavaScript, Kotlin, Java, Python, Rust (2026년 12월 24일 기준)

## :: GitHub API ::

토큰 없이 노선도를 그릴 경우, GitHub API 정책에 의해 한도가 금방 소진될 수 있어요.

- IP당 API 호출 상한 = 60 [회/hr]

토큰 없이 노선도를 하나 만들면 API를 2번 호출하고, "성장 보기"는 선택한 커밋마다 1번씩 추가로 호출해요.

특히, 여러 사람이 같은 IP를 통해 API를 호출할 시 한도가 빠르게 소진될 수 있어요.

`GitHub 토큰 (PAT)`에 fine-grained 토큰을 넣으면, 해당 계정 기준으로 시간당 5,000번으로 호출 횟수가 늘어나요. (이 토큰은 공개 저장소를 열 때에도 쓰여요)

## :: fine-grained 토큰 ::

비공개 저장소를 열기 위해서는, Metrository가 해당 저장소의 콘텐츠를 읽을 수 있어야 해요.

`GitHub 토큰 (PAT)` 칸에 Contents를 읽을 수 있는 권한이 부여된 fine-grained 토큰을 넣어주세요.

1. GitHub 오른쪽 위 프로필을 눌러 Settings로 가요.
2. 좌측 내비게이션의 맨 하단의 Developer settings > Personal access tokens > Fine-grained tokens를 눌러주세요.
3. Generate new token 버튼을 눌러요.
4. Token name, Description 등은 자유롭게 입력해요. (Expiration은 가급적 짧게)
5. Repository access에서 All repositories, 혹은 Only select repositories를 고르고 열어볼 저장소만 골라요.
6. Permissions에서 Add permissions 버튼을 누르고, Contents > Read-only를 선택하세요.
7. Generate token을 누른 뒤 토큰을 복사해 토큰 칸에 붙여 넣어요.

> classic을 넣어도 동작은 하지만, fine-grained가 권장되는 방향이에요.

토큰은 열어 둔 탭의 메모리에만 두고 api.github.com에만 보내며, 공유 링크에 포함되거나 별도로 수집하지 않아요.

## :: License ::

이 프로젝트는 [MIT 라이선스](LICENSE)로 선언되었어요.

지하철 노선망 15곳의 비교 자료: Gallotti, Porter & Barthelemy (2016), *Science Advances* 2:e1500445, Table S1([doi:10.1126/sciadv.1500445](https://doi.org/10.1126/sciadv.1500445)), 이 자료는 MIT가 아니라 CC BY-NC 4.0을 따르며, 논문이 밝힌 자료 시점은 2009년이라 지금 노선망과 다를 수 있어요.