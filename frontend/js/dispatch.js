(function () {
  const MODAL_ID = 'dispatch';
  const CONTENT_ID = 'dispatch-api-doc-content';
  const API_DOC_PORT_LINE = '后端默认端口: 8790';
  const API_DOC_SECTIONS = [
    {
      title: '基础与元信息',
      endpoints: ['GET /api', 'GET /api/health', 'GET /health', 'GET /api/meta', 'GET /api.meta'],
    },
    {
      title: '仪表盘与模块',
      endpoints: ['GET /api/dashboard', 'GET /api/modules'],
    },
    {
      title: '天气模块',
      endpoints: ['GET /api/weather', 'GET /api/weather/current'],
    },
    {
      title: '航线飞行模块',
      endpoints: ['GET /api/route-flight', 'GET /api/route-flight/metrics', 'GET /api/route-flight/link'],
    },
    {
      title: '无人机状态模块',
      endpoints: [
        'GET /api/drone-status',
        'GET /api/drone-status/main',
        'PUT /api/drone-status/main',
        'GET /api/drone-status/sub-drone',
        'PUT /api/drone-status/sub-drone',
        'GET /api/drone-status/thresholds',
        'PUT /api/drone-status/thresholds',
      ],
    },
    {
      title: '任务模块',
      endpoints: ['GET /api/task', 'GET /api/task/progress', 'PUT /api/task/progress'],
    },
    {
      title: '视觉模块',
      endpoints: [
        'GET /api/visual',
        'GET /api/visual/view',
        'PUT /api/visual/view',
        'GET /api/visual/position',
        'PUT /api/visual/position',
        'GET /api/visual/route',
        'PUT /api/visual/route',
      ],
    },
    {
      title: '机场模块',
      endpoints: [
        'GET /api/airport',
        'GET /api/airport/environment',
        'PUT /api/airport/environment',
        'GET /api/airport/storage',
        'PUT /api/airport/storage',
      ],
    },
    {
      title: '兼容接口',
      endpoints: [
        'GET /api/drone',
        'GET /api/drone/flight',
        'GET /api/drone/storage',
        'GET /api/sub-drone',
        'GET /api/sub-drone/link',
      ],
    },
    {
      title: '控制相关',
      endpoints: ['POST /api/control', 'GET /api/control/log'],
    },
    {
      title: '视频流配置',
      endpoints: ['GET /api/video/stream-config', 'PUT /api/video/stream-config'],
    },
    {
      title: '预留接入',
      endpoints: ['POST /api/reserved/dashboard/ingest', 'POST /api/reserved/video/stream'],
    },
  ];

  function appendSharedApiDocSections(lines) {
    lines.push(API_DOC_PORT_LINE, '');

    API_DOC_SECTIONS.forEach((section, sectionIndex) => {
      lines.push(section.title);
      section.endpoints.forEach((endpoint) => lines.push('- ' + endpoint));

      if (sectionIndex < API_DOC_SECTIONS.length - 1) {
        lines.push('');
      }
    });
  }

  function getApiBaseUrl() {
    try {
      if (typeof getActiveApiBaseUrl === 'function') {
        return getActiveApiBaseUrl() || '';
      }
    } catch (error) {
      console.warn('[调度文档] 获取 API Base URL 失败:', error.message);
    }
    return '';
  }

  async function safeGetJson(endpoint) {
    try {
      const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.json();
    } catch (error) {
      console.warn(`[调度文档] 请求 ${endpoint} 失败:`, error.message);
      return null;
    }
  }

  function getFallbackApiDocText() {
    const lines = ['后端 API 文档（离线回退）', ''];
    appendSharedApiDocSections(lines);
    return lines.join('\n');
  }

  function buildApiDocText(metaData, modulesData) {
    if (!metaData || typeof metaData !== 'object') {
      return getFallbackApiDocText();
    }

    const lines = [
      '后端 API 文档（实时）',
      '',
      `服务: ${metaData.service || '--'}`,
      `版本: ${metaData.version || '--'}`,
      `端口: ${metaData.port || '--'}`,
      '',
    ];

    appendSharedApiDocSections(lines);

    if (modulesData && typeof modulesData === 'object') {
      lines.push('', '模块接口映射（/api/modules）');
      lines.push(JSON.stringify(modulesData.modules || {}, null, 2));
    }

    const controlTypes = Array.isArray(metaData.supportedControlTypes)
      ? metaData.supportedControlTypes
      : [];

    if (controlTypes.length > 0) {
      lines.push('', '支持的控制类型');
      controlTypes.forEach((type) => lines.push(`- ${type}`));
    }

    return lines.join('\n');
  }

  function ensureModal() {
    if (document.getElementById(MODAL_ID)) {
      return;
    }

    const wrapper = document.createElement('div');
    wrapper.id = MODAL_ID;
    wrapper.className = 'dispatch';
    wrapper.setAttribute('role', 'dialog');
    wrapper.setAttribute('aria-modal', 'true');
    wrapper.setAttribute('aria-labelledby', 'dispatch-api-doc-title');

    wrapper.innerHTML = `
      <div class="dispatch__mask" data-role="mask"></div>
      <section class="dispatch__panel">
        <header class="dispatch__header">
          <h2 id="dispatch-api-doc-title">后端 API 文档</h2>
          <button type="button" class="dispatch__close" data-role="close" aria-label="关闭文档">
            <i class="fas fa-times"></i>
          </button>
        </header>
        <div class="dispatch__body">
          <pre id="${CONTENT_ID}" class="dispatch__content">正在加载...</pre>
        </div>
      </section>
    `;

    document.body.appendChild(wrapper);

    const closeButton = wrapper.querySelector('[data-role="close"]');
    const mask = wrapper.querySelector('[data-role="mask"]');

    closeButton?.addEventListener('click', closeModal);
    mask?.addEventListener('click', closeModal);
  }

  function openModalWithText(text) {
    ensureModal();
    const modal = document.getElementById(MODAL_ID);
    const content = document.getElementById(CONTENT_ID);
    if (!modal || !content) return;

    content.textContent = text;
    modal.classList.add('dispatch--open');
    document.body.classList.add('dispatch-open');
  }

  function closeModal() {
    const modal = document.getElementById(MODAL_ID);
    if (!modal) return;

    modal.classList.remove('dispatch--open');
    document.body.classList.remove('dispatch-open');
  }

  async function openApiDocModal() {
    if (typeof showToast === 'function') {
      showToast('正在加载后端 API 文档...', 'info');
    }

    const [metaData, modulesData] = await Promise.all([
      safeGetJson('/api/meta'),
      safeGetJson('/api/modules'),
    ]);

    openModalWithText(buildApiDocText(metaData, modulesData));

    if (typeof showToast !== 'function') {
      return;
    }

    if (metaData) {
      showToast('已打开后端 API 文档', 'success');
    } else {
      showToast('后端不可用，已展示离线 API 文档', 'warning');
    }
  }

  function bindDispatchButton() {
    const button = document.getElementById('btn-dispatch');
    if (!button) return;

    button.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      await openApiDocModal();
    }, true);
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeModal();
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    bindDispatchButton();
  });
})();
