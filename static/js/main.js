document.addEventListener('DOMContentLoaded', function() {
    const analyzeForm = document.getElementById('analyzeForm');
    const stockCodeInput = document.getElementById('stockCode');
    const autocompleteDropdown = document.getElementById('autocompleteDropdown');
    const loadingIndicator = document.getElementById('loadingIndicator');
    const emptyState = document.getElementById('emptyState');
    const resultsArea = document.getElementById('resultsArea');
    const chartsArea = document.getElementById('chartsArea');
    const chartImages = document.getElementById('chartImages');
    const analysisResult = document.getElementById('analysisResult');
    const analysisText = document.getElementById('analysisText');
    const stockInfoCard = document.getElementById('stockInfoCard');
    const stockInfoBody = document.getElementById('stockInfoBody');
    const stockNameDisplay = document.getElementById('stockNameDisplay');

    let debounceTimer = null;
    let activeIndex = -1;
    let currentSuggestions = [];
    let isSelecting = false;
    let resolvedStockName = '';

    // ===== Autocomplete =====
    stockCodeInput.addEventListener('input', function() {
        const query = this.value.trim();
        if (isSelecting) { isSelecting = false; return; }

        clearTimeout(debounceTimer);

        if (query.length < 1) {
            hideAutocomplete();
            return;
        }

        debounceTimer = setTimeout(() => fetchSuggestions(query), 200);
    });

    stockCodeInput.addEventListener('keydown', function(e) {
        const items = autocompleteDropdown.querySelectorAll('.autocomplete-item');

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            activeIndex = Math.min(activeIndex + 1, items.length - 1);
            updateActiveItem(items);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            activeIndex = Math.max(activeIndex - 1, -1);
            updateActiveItem(items);
        } else if (e.key === 'Enter') {
            if (activeIndex >= 0 && items.length > 0) {
                e.preventDefault();
                items[activeIndex].click();
            }
        } else if (e.key === 'Escape') {
            hideAutocomplete();
        }
    });

    stockCodeInput.addEventListener('blur', function() {
        setTimeout(() => hideAutocomplete(), 150);
    });

    function fetchSuggestions(query) {
        axios.get('/search_stocks', { params: { q: query } })
            .then(response => {
                if (response.data.success && response.data.results.length > 0) {
                    currentSuggestions = response.data.results;
                    activeIndex = -1;
                    renderAutocomplete(currentSuggestions);
                } else {
                    renderNoResults(query);
                }
            })
            .catch(() => hideAutocomplete());
    }

    function renderAutocomplete(results) {
        autocompleteDropdown.innerHTML = '';
        results.forEach((item, index) => {
            const div = document.createElement('div');
            div.className = 'autocomplete-item';
            div.innerHTML = `
                <span class="stock-code">${highlightMatch(item.code, stockCodeInput.value)}</span>
                <span class="stock-name">${highlightMatch(item.name, stockCodeInput.value)}</span>
            `;
            div.addEventListener('mousedown', function(e) {
                e.preventDefault();
                isSelecting = true;
                selectStock(item);
            });
            autocompleteDropdown.appendChild(div);
        });
        autocompleteDropdown.classList.remove('hidden');
    }

    function renderNoResults(query) {
        autocompleteDropdown.innerHTML = `<div class="autocomplete-empty">未找到匹配 "<strong>${escapeHtml(query)}</strong>" 的股票</div>`;
        autocompleteDropdown.classList.remove('hidden');
    }

    function updateActiveItem(items) {
        items.forEach((item, i) => {
            item.classList.toggle('active', i === activeIndex);
        });
        if (activeIndex >= 0 && items[activeIndex]) {
            items[activeIndex].scrollIntoView({ block: 'nearest' });
        }
    }

    function hideAutocomplete() {
        autocompleteDropdown.classList.add('hidden');
        activeIndex = -1;
    }

    function selectStock(item) {
        stockCodeInput.value = item.code;
        resolvedStockName = item.name;
        hideAutocomplete();
    }

    function highlightMatch(text, query) {
        const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(${escaped})`, 'gi');
        return text.replace(regex, '<mark class="highlight-match">$1</mark>');
    }

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // ===== Form Submit =====
    analyzeForm.addEventListener('submit', function(e) {
        e.preventDefault();

        const inputValue = stockCodeInput.value.trim();
        if (!inputValue) {
            shakeElement(stockCodeInput);
            return;
        }

        // Show loading
        loadingIndicator.classList.remove('hidden');
        emptyState.classList.add('hidden');
        resultsArea.classList.add('hidden');
        hideAutocomplete();

        // Resolve stock: could be code or name
        resolveAndAnalyze(inputValue);
    });

    function resolveAndAnalyze(query) {
        axios.get('/resolve_stock', { params: { q: query } })
            .then(response => {
                if (response.data.success) {
                    const { code, name } = response.data;
                    resolvedStockName = name;
                    stockCodeInput.value = code;
                    if (stockNameDisplay) {
                        stockNameDisplay.textContent = name;
                    }
                    fetchStockInfo(code);
                    runAnalysis(code);
                } else {
                    loadingIndicator.classList.add('hidden');
                    emptyState.classList.remove('hidden');
                    showToast(response.data.error || '未找到匹配的股票', 'error');
                }
            })
            .catch(error => {
                loadingIndicator.classList.add('hidden');
                emptyState.classList.remove('hidden');
                const msg = error.response?.data?.error || '搜索失败，请检查输入';
                showToast(msg, 'error');
            });
    }

    function runAnalysis(stockCode) {
        const formData = new FormData();
        formData.append('stock_code', stockCode);
        formData.append('period', document.getElementById('period').value);

        axios.post('/analyze', formData)
            .then(response => {
                loadingIndicator.classList.add('hidden');

                if (response.data.success) {
                    resultsArea.classList.remove('hidden');
                    displayCharts(response.data.charts, stockCode);
                    displayAnalysisResult(response.data.analysis_result);
                }
            })
            .catch(error => {
                loadingIndicator.classList.add('hidden');
                let errorMessage = '分析过程中出错';
                if (error.response?.data?.error) {
                    errorMessage = error.response.data.error;
                }
                showToast(errorMessage, 'error');
                console.error('Error:', error);
            });
    }

    // ===== Stock Info =====
    function fetchStockInfo(stockCode) {
        stockInfoCard.classList.add('hidden');

        axios.get(`/stock_info/${stockCode}`)
            .then(response => {
                if (response.data.success) {
                    displayStockInfo(response.data.data);
                }
            })
            .catch(error => console.error('Error fetching stock info:', error));
    }

    function displayStockInfo(data) {
        stockInfoBody.innerHTML = '';

        if (!data || Object.keys(data).length === 0) {
            stockInfoBody.innerHTML = '<p style="text-align:center;color:var(--text-muted);padding:12px 0;font-size:0.85rem;">无法获取股票信息</p>';
            stockInfoCard.classList.remove('hidden');
            return;
        }

        const table = document.createElement('table');
        table.className = 'stock-info-table';
        const tbody = document.createElement('tbody');

        const priorityFields = [
            '股票简称', '股票代码', '所处行业',
            '最新价', '涨跌幅', '成交量(万)', '成交额(万)',
            '总市值', '流通市值', '市盈率', '市净率'
        ];

        for (const field of priorityFields) {
            if (data[field]) {
                tbody.appendChild(createInfoRow(field, data[field]));
            }
        }

        for (const [key, value] of Object.entries(data)) {
            if (!priorityFields.includes(key)) {
                tbody.appendChild(createInfoRow(key, value));
            }
        }

        table.appendChild(tbody);
        stockInfoBody.appendChild(table);
        stockInfoCard.classList.remove('hidden');
    }

    function createInfoRow(label, value) {
        const row = document.createElement('tr');
        const th = document.createElement('th');
        th.textContent = label;
        const td = document.createElement('td');
        td.textContent = value;

        if (label === '涨跌幅') {
            if (value && (value.includes('-') || value.startsWith('-'))) {
                td.className = 'text-success';
            } else if (value && (value.includes('+') || parseFloat(value) > 0)) {
                td.className = 'text-danger';
            }
        }

        row.appendChild(th);
        row.appendChild(td);
        return row;
    }

    // ===== Charts =====
    function displayCharts(charts, stockCode) {
        chartImages.innerHTML = '';

        if (!charts || charts.length === 0) {
            chartImages.innerHTML = '<p style="text-align:center;color:var(--text-muted);padding:20px;font-size:0.85rem;">未找到图表</p>';
            chartsArea.classList.remove('hidden');
            return;
        }

        const htmlCharts = charts.filter(c => c.endsWith('.html'));

        if (htmlCharts.length === 0) {
            chartImages.innerHTML = '<p style="text-align:center;color:var(--text-muted);padding:20px;font-size:0.85rem;">未找到交互式图表</p>';
            chartsArea.classList.remove('hidden');
            return;
        }

        for (const chart of htmlCharts) {
            const chartDiv = document.createElement('div');
            chartDiv.className = 'chart-container';

            const loadingMsg = document.createElement('div');
            loadingMsg.className = 'chart-loading';
            loadingMsg.innerHTML = '<div class="spinner-border-sm"></div> <span>图表加载中…</span>';
            chartDiv.appendChild(loadingMsg);

            const iframe = document.createElement('iframe');
            iframe.src = `/output/charts/${chart}`;
            iframe.style.width = '100%';
            iframe.style.height = '650px';
            iframe.style.border = 'none';
            iframe.onload = () => { loadingMsg.style.display = 'none'; };
            chartDiv.appendChild(iframe);

            const link = document.createElement('a');
            link.href = `/output/charts/${chart}`;
            link.target = '_blank';
            link.className = 'btn';
            link.textContent = '↗ 在新窗口中查看';
            chartDiv.appendChild(link);

            chartImages.appendChild(chartDiv);
        }

        chartsArea.classList.remove('hidden');
    }

    // ===== Analysis Result =====
    function displayAnalysisResult(result) {
        if (!result) {
            analysisResult.classList.add('hidden');
            return;
        }

        analysisText.innerHTML = convertMarkdownToHTML(result);
        analysisResult.classList.remove('hidden');
    }

    function convertMarkdownToHTML(markdown) {
        if (!markdown) return '';

        let html = markdown
            .replace(/^# (.+)$/gm, '<h1>$1</h1>')
            .replace(/^## (.+)$/gm, '<h2>$1</h2>')
            .replace(/^### (.+)$/gm, '<h3>$1</h3>')
            .replace(/^#### (.+)$/gm, '<h4>$1</h4>')
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em>$1</em>')
            .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
            .replace(/^> (.+)$/gm, '<blockquote>$1</blockquote>');

        const tableRegex = /^\|(.+)\|\s*\n\|([\s-:]+)\|\s*\n((^\|.+\|\s*\n)+)/gm;
        html = html.replace(tableRegex, function(match, header, separator, rows) {
            const headers = header.split('|').map(h => h.trim()).filter(h => h);
            const headerRow = '<tr>' + headers.map(h => `<th>${h}</th>`).join('') + '</tr>';
            const tableRows = rows.split('\n').filter(row => row.trim());
            const bodyRows = tableRows.map(row => {
                const cells = row.split('|').map(cell => cell.trim()).filter(cell => cell);
                return '<tr>' + cells.map(cell => `<td>${cell}</td>`).join('') + '</tr>';
            }).join('');
            return `<div class="table-responsive"><table><thead>${headerRow}</thead><tbody>${bodyRows}</tbody></table></div>`;
        });

        html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
        let parts = html.split('\n');
        let inList = false;
        for (let i = 0; i < parts.length; i++) {
            if (parts[i].startsWith('<li>') && !inList) {
                parts[i] = '<ul>' + parts[i];
                inList = true;
            } else if (!parts[i].startsWith('<li>') && inList) {
                parts[i - 1] = parts[i - 1] + '</ul>';
                inList = false;
            }
        }
        if (inList) parts[parts.length - 1] = parts[parts.length - 1] + '</ul>';
        html = parts.join('\n');

        html = html.replace(/^([^<\n].+)$/gm, '<p>$1</p>');
        html = html.replace(/<br\s*\/?>\s*<br\s*\/?>/g, '<br>');

        html = html.replace(/\b(\d{6})\b/g, '<span class="badge">$1</span>');
        html = html.replace(/([^-])([\d.]+%)/g, '$1<span style="color:var(--accent-red)">$2</span>');
        html = html.replace(/(-[\d.]+%)/g, '<span style="color:var(--accent-green)">$1</span>');
        html = html.replace(/([（(]?)((?:目标价|支撑位|压力位|止损位)[：:]([\d.]+)([）)]?))/g,
            '$1<span class="stock-highlight">$2</span>');
        html = html.replace(/(注意|提示|风险|建议|总结|结论|策略)[:：]/g,
            '<span style="color:var(--accent-red);font-weight:700">$1：</span>');

        return html;
    }

    // ===== Toast =====
    function showToast(message, type) {
        let toast = document.querySelector('.toast-notification');
        if (!toast) {
            toast = document.createElement('div');
            toast.className = 'toast-notification';
            document.body.appendChild(toast);
        }

        toast.textContent = message;
        toast.className = 'toast-notification toast-' + (type || 'info') + ' toast-show';

        clearTimeout(toast._timeout);
        toast._timeout = setTimeout(() => toast.classList.remove('toast-show'), 3500);
    }

    function shakeElement(el) {
        el.style.animation = 'none';
        el.offsetHeight;
        el.style.animation = 'shake 0.5s ease';
        el.style.borderColor = 'var(--accent-red)';
        setTimeout(() => {
            el.style.borderColor = '';
            el.style.animation = '';
        }, 600);
    }

    // Inject dynamic styles
    const style = document.createElement('style');
    style.textContent = `
        .toast-notification {
            position: fixed;
            bottom: 32px;
            left: 50%;
            transform: translateX(-50%) translateY(80px);
            padding: 12px 28px;
            background: var(--bg-card);
            color: var(--text-primary);
            border: 1px solid var(--border);
            border-radius: 100px;
            font-size: 0.85rem;
            font-weight: 500;
            z-index: 9999;
            pointer-events: none;
            opacity: 0;
            transition: all 0.35s cubic-bezier(0.4, 0, 0.2, 1);
            box-shadow: var(--shadow-lg);
            backdrop-filter: blur(12px);
        }
        .toast-notification.toast-show { transform: translateX(-50%) translateY(0); opacity: 1; }
        .toast-notification.toast-error { border-color: var(--accent-red); color: var(--accent-red); }
        .highlight-match { background: rgba(245,158,11,0.25); color: var(--accent); padding: 1px 0; border-radius: 2px; }
        @keyframes shake {
            0%, 100% { transform: translateX(0); }
            20% { transform: translateX(-6px); }
            40% { transform: translateX(6px); }
            60% { transform: translateX(-4px); }
            80% { transform: translateX(4px); }
        }
    `;
    document.head.appendChild(style);
});
