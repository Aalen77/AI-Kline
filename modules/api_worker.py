"""独立子进程调用 DeepSeek API，绕过 Flask 进程内的网络限制"""
import sys
import json
import os

# 必须在 import urllib 之前清除代理
for key in ('HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy'):
    os.environ[key] = ''
os.environ['no_proxy'] = '*'

# 从环境变量读取配置（由父进程 ai_analyzer.py 传入，无需加载 .env）
API_KEY = os.environ.get("API_KEY", "")
BASE_URL = os.environ.get("BASE_URL", "https://api.deepseek.com")
MODEL_NAME = os.environ.get("MODEL_NAME", "deepseek-v4-pro")

def call_api(prompt: str) -> str:
    import urllib.request

    body = json.dumps({
        'model': MODEL_NAME,
        'messages': [
            {'role': 'system', 'content': '你是一位专业的股票分析师，请基于以下数据分析股票的技术面和基本面情况，并预测上涨的概率。'},
            {'role': 'user', 'content': prompt},
        ],
        'temperature': 0,
        'top_p': 0.95,
        'seed': 5,
        'max_tokens': 4096,
    }, ensure_ascii=False).encode('utf-8')

    req = urllib.request.Request(
        f'{BASE_URL}/v1/chat/completions',
        data=body,
        headers={
            'Authorization': f'Bearer {API_KEY}',
            'Content-Type': 'application/json; charset=utf-8',
        },
    )
    resp = urllib.request.urlopen(req, timeout=180)
    return json.loads(resp.read())['choices'][0]['message']['content']


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')

    # 从临时文件读取 prompt（参数传入文件路径）
    if len(sys.argv) < 2:
        sys.stderr.write('ERROR: 缺少prompt文件路径参数')
        sys.exit(1)

    with open(sys.argv[1], 'r', encoding='utf-8') as f:
        prompt = f.read()

    try:
        result = call_api(prompt)
        sys.stdout.write(result)
    except Exception as e:
        sys.stderr.write(f'ERROR:{e}')
        sys.exit(1)
