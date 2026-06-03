#!/bin/bash
# 启动脚本 - 极智嘉工单分析系统 v2

set -e
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

export JAVA_HOME="/opt/homebrew/opt/openjdk@17"
export PATH="$JAVA_HOME/bin:$PATH"

echo "=== 极智嘉工单分析系统 v2 ==="
echo ""

# Check LLM API key
if [ -z "$OPENAI_API_KEY" ] && [ -z "$LLM_API_KEY" ]; then
    echo "⚠️  警告：未设置 OPENAI_API_KEY 或 LLM_API_KEY 环境变量，LLM 分类将不可用"
    echo "   请运行: export OPENAI_API_KEY=your_key_here"
    echo ""
fi

# Start backend
echo ">>> 启动后端 (Spring Boot)..."
cd "$SCRIPT_DIR/backend"
mvn -q spring-boot:run &
BACKEND_PID=$!
echo "    后端 PID: $BACKEND_PID"

# Wait for backend to start
echo "    等待后端启动..."
for i in {1..30}; do
    if curl -s http://localhost:8080/api/analyze/status > /dev/null 2>&1; then
        echo "    ✅ 后端已就绪"
        break
    fi
    sleep 2
done

# Start frontend
echo ">>> 启动前端 (React)..."
cd "$SCRIPT_DIR/frontend"
npm run dev &
FRONTEND_PID=$!
echo "    前端 PID: $FRONTEND_PID"

echo ""
echo "=== 服务已启动 ==="
echo "   前端: http://localhost:3000"
echo "   后端: http://localhost:8080"
echo ""
echo "按 Ctrl+C 停止所有服务"

trap "echo '正在停止...'; kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit 0" SIGINT SIGTERM
wait
