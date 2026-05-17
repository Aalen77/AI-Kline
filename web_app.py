import os

# 必须在导入 akshare/requests 之前绕过系统代理
# Windows 系统代理（如 Clash）会拦截 eastmoney.com 请求导致超时
for key in ('HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy'):
    os.environ[key] = ''
os.environ['no_proxy'] = '*'
os.environ['NO_PROXY'] = '*'

import json
from flask import Flask, render_template, request, jsonify, send_from_directory
from modules.data_fetcher import StockDataFetcher
from modules.technical_analyzer import TechnicalAnalyzer
from modules.visualizer import Visualizer
from modules.ai_analyzer import AIAnalyzer
from dotenv import load_dotenv
import matplotlib
# 设置 matplotlib 使用非 GUI 后端以避免 tkinter 依赖
matplotlib.use('Agg')

# 加载环境变量
load_dotenv()

app = Flask(__name__, static_folder='static', template_folder='templates')

# 确保输出目录存在
os.makedirs('./output', exist_ok=True)
os.makedirs('./output/charts', exist_ok=True)

# 初始化各模块
data_fetcher = StockDataFetcher()
technical_analyzer = TechnicalAnalyzer()
visualizer = Visualizer()
ai_analyzer = AIAnalyzer()

# 缓存股票代码-名称映射
_stock_list_cache = None

def get_stock_list():
    """获取A股股票列表（带缓存）"""
    global _stock_list_cache
    if _stock_list_cache is None:
        import akshare as ak
        df = ak.stock_info_a_code_name()
        _stock_list_cache = df
    return _stock_list_cache

@app.route('/')
def index():
    """首页"""
    return render_template('index.html')

@app.route('/analyze', methods=['POST'])
def analyze():
    """分析股票"""
    data = request.form
    stock_code = data.get('stock_code')
    period = data.get('period', '1年')
    save_path = './output'
    
    if not stock_code:
        return jsonify({'error': '请输入股票代码'}), 400
    
    try:
        # 获取股票数据
        stock_data = data_fetcher.fetch_stock_data(stock_code, period)
        
        if stock_data.empty:
            return jsonify({'error': f'未找到股票 {stock_code} 的数据'}), 404
        
        # 获取财务和新闻数据
        financial_data = data_fetcher.fetch_financial_data(stock_code)
        news_data = data_fetcher.fetch_news_data(stock_code)
        
        # 计算技术指标
        indicators = technical_analyzer.calculate_indicators(stock_data)
        
        # 生成可视化图表
        chart_path = visualizer.create_charts(stock_data, indicators, stock_code, save_path)
        
        # AI分析预测
        analysis_result = ai_analyzer.analyze(stock_data, indicators, financial_data, news_data, stock_code, save_path)
        
        # 保存分析结果
        result_path = os.path.join(save_path, f"{stock_code}_analysis_result.txt")
        with open(result_path, 'w', encoding='utf-8') as f:
            f.write(analysis_result)
        
        # 准备返回数据
        chart_files = []
        for file in os.listdir(os.path.join(save_path, 'charts')):
            if file.startswith(stock_code) and (file.endswith('.png') or file.endswith('.html')):
                chart_files.append(file)
        
        return jsonify({
            'success': True,
            'stock_code': stock_code,
            'charts': chart_files,
            'analysis_result': analysis_result
        })
    
    except Exception as e:
        return jsonify({'error': f'分析过程中出错: {str(e)}'}), 500

@app.route('/output/charts/<path:filename>')
def serve_chart(filename):
    """提供图表文件"""
    return send_from_directory('output/charts', filename)

@app.route('/stock_info/<stock_code>')
def get_stock_info(stock_code):
    """获取股票基本信息"""
    try:
        import akshare as ak
        stock_info = ak.stock_individual_info_em(symbol=stock_code)
        if not stock_info.empty:
            # 转换为字典列表
            info_dict = {
                row['item']: row['value']
                for _, row in stock_info.iterrows()
            }
            return jsonify({'success': True, 'data': info_dict})
        else:
            return jsonify({'error': f'未找到股票 {stock_code} 的信息'}), 404
    except Exception as e:
        return jsonify({'error': f'获取股票信息时出错: {str(e)}'}), 500

@app.route('/search_stocks')
def search_stocks():
    """搜索股票（支持代码和名称模糊匹配）"""
    q = request.args.get('q', '').strip()
    if not q or len(q) < 1:
        return jsonify({'success': True, 'results': []})

    try:
        df = get_stock_list()
        # 模糊匹配：代码或名称包含关键词
        mask = df['code'].str.contains(q, na=False) | df['name'].str.contains(q, na=False)
        results = df[mask].head(20)  # 最多返回20条
        return jsonify({
            'success': True,
            'results': [{'code': r['code'], 'name': r['name']} for _, r in results.iterrows()]
        })
    except Exception as e:
        return jsonify({'error': f'搜索失败: {str(e)}'}), 500

@app.route('/resolve_stock')
def resolve_stock():
    """根据代码或名称解析股票代码"""
    q = request.args.get('q', '').strip()
    if not q:
        return jsonify({'success': False, 'error': '请输入股票代码或名称'}), 400

    try:
        df = get_stock_list()
        # 先精确匹配代码
        exact_code = df[df['code'] == q]
        if not exact_code.empty:
            r = exact_code.iloc[0]
            return jsonify({'success': True, 'code': r['code'], 'name': r['name']})

        # 再精确匹配名称
        exact_name = df[df['name'] == q]
        if not exact_name.empty:
            r = exact_name.iloc[0]
            return jsonify({'success': True, 'code': r['code'], 'name': r['name']})

        # 模糊匹配（取第一个）
        mask = df['code'].str.contains(q, na=False) | df['name'].str.contains(q, na=False)
        results = df[mask]
        if not results.empty:
            r = results.iloc[0]
            return jsonify({'success': True, 'code': r['code'], 'name': r['name']})

        return jsonify({'success': False, 'error': f'未找到匹配 "{q}" 的股票'}), 404
    except Exception as e:
        return jsonify({'error': f'解析失败: {str(e)}'}), 500

@app.route('/ping_net')
def ping_net():
    """诊断网络连通性"""
    import socket
    import ssl
    result = {}

    # DNS test
    try:
        ip = socket.gethostbyname('api.deepseek.com')
        result['dns'] = ip
    except Exception as e:
        result['dns'] = str(e)

    # TCP test
    try:
        s = socket.create_connection(('api.deepseek.com', 443), timeout=10)
        result['tcp'] = 'OK'
        # TLS test
        try:
            ctx = ssl.create_default_context()
            ss = ctx.wrap_socket(s, server_hostname='api.deepseek.com')
            result['tls'] = 'OK'
            ss.close()
        except Exception as e:
            result['tls'] = str(e)
        finally:
            try: s.close()
            except: pass
    except Exception as e:
        result['tcp'] = str(e)

    return jsonify(result)

@app.route('/ping_ai')
def ping_ai():
    """诊断AI API连通性"""
    import urllib.request
    import json as j
    # 模拟大型 payload（和真实分析请求一样大）
    large_content = '请分析股票' * 2000
    data = j.dumps({
        'model': os.getenv('MODEL_NAME', 'deepseek-v4-pro'),
        'messages': [{'role': 'user', 'content': large_content}],
        'max_tokens': 100,
    }).encode()
    try:
        req = urllib.request.Request(
            'https://api.deepseek.com/v1/chat/completions',
            data=data,
            headers={
                'Authorization': f'Bearer {os.getenv("API_KEY")}',
                'Content-Type': 'application/json',
            },
        )
        resp = urllib.request.urlopen(req, timeout=60)
        return jsonify({'status': resp.status, 'len': len(resp.read())})
    except Exception as e:
        return jsonify({'error': f'{type(e).__name__}: {str(e)}'})

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000, threaded=False)  # 禁用多线程