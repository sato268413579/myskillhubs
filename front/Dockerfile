FROM node:18

WORKDIR /app

# package.json と package-lock.json をコピーして依存関係をインストール
COPY package*.json ./
RUN npm install

# ソースコードをコピー
COPY . .

# API の宛先 (docker-compose-prd.yml の build.args から渡す)
# 環境変数は .env ファイルより優先されるので、サーバー上の front/.env に開発用の値が残っていても上書きされる
ARG REACT_APP_API_URL=https://dev.myskillhubs.com/api
ENV REACT_APP_API_URL=$REACT_APP_API_URL

# 本番用ビルド
RUN npm run build

RUN npm install -g serve
CMD ["serve", "-s", "build", "-l", "3000"]

# 開発時のみ
# CMD ["npm", "start"]
