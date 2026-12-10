/**
 * SENTRY - Utilitário de Comunicação com a API REST
 */

const API_BASE = '/api/v1';

async function apiFetch(endpoint, options = {}) {
    const url = endpoint.startsWith('http') || endpoint.startsWith('/api') 
        ? endpoint 
        : `${API_BASE}${endpoint}`;

    const config = {
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            ...(options.headers || {})
        },
        credentials: 'same-origin',
        ...options
    };

    if (config.body && typeof config.body === 'object') {
        config.body = JSON.stringify(config.body);
    }

    try {
        const response = await fetch(url, config);
        const data = await response.json().catch(() => null);

        if (!response.ok) {
            const errorMsg = data?.message || `Erro HTTP ${response.status}: ${response.statusText}`;
            const error = new Error(errorMsg);
            error.status = response.status;
            error.code = data?.errorCode || 'HTTP_ERROR';
            error.data = data;
            throw error;
        }

        return data;
    } catch (err) {
        throw err;
    }
}

/**
 * Exibe notificação flutuante tipo Toast
 * @param {string} message Mensagem a ser exibida
 * @param {'success' | 'danger' | 'warning' | 'info'} type Tipo do alerta
 */
function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    const icons = {
        success: '✓',
        danger: '✕',
        warning: '⚠',
        info: 'ℹ'
    };

    toast.innerHTML = `
        <span style="font-weight: 700; font-size: 1.1rem;">${icons[type] || '•'}</span>
        <div style="flex: 1; font-size: 0.88rem; line-height: 1.3;">${escapeHtml(message)}</div>
    `;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 4500);
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function formatDate(dateStr) {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;
    return date.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}
