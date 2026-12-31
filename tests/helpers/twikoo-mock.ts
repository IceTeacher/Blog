/**
 * 模拟 twikoo@2.0.23 真实内置样式冲突规则与 DOM 结构的测试桩：
 * 包含 `.tk-row.actions { margin-left: 3.5rem }`、6 类选择器按钮悬停 `#409eff`、
 * `.tk-avatar { border-radius: 5px }`、`.tk-button__label` 结构、
 * `.tk-actions` 管理员操作栏、`.tk-sort-item` 与 `.tk-tag-*` 等真实规则。
 */
export const REALISTIC_TWIKOO_20_SCRIPT = `
(() => {
  const style = document.createElement("style");
  style.setAttribute("data-twikoo", "");
  style.textContent = [
    ".twikoo .tk-row { flex-direction: row; flex: 1; justify-content: space-between; display: flex; }",
    ".twikoo .tk-col { flex-direction: column; flex: 1; display: flex; }",
    ".twikoo .tk-meta-input { display: flex; margin-bottom: .5rem; }",
    ".twikoo .tk-input textarea { min-height: 66px; width: 100%; }",
    ".twikoo .tk-row.actions { justify-content: flex-end; align-items: center; margin-top: 1rem; margin-bottom: 1rem; margin-left: 3.5rem; position: relative; }",
    ".twikoo .tk-row-actions-start { flex: 1; align-items: center; display: flex; }",
    ".twikoo .tk-button { color: currentColor; cursor: pointer; white-space: nowrap; background-color: #90939910; border: 1px solid #9093994f; border-radius: 4px; padding: 9px 15px; font-size: .75rem; line-height: 1; display: inline-block; }",
    ".twikoo .tk-button:not(.tk-button--primary):not(.tk-button--text):not(.is-disabled):active,.twikoo .tk-button:not(.tk-button--primary):not(.tk-button--text):not(.is-disabled):focus,.twikoo .tk-button:not(.tk-button--primary):not(.tk-button--text):not(.is-disabled):hover { color: #409eff; background-color: #409eff10; border-color: #409eff80; }",
    ".twikoo .tk-button--primary { color: #fff; background: #409eff; border-color: #409eff; }",
    ".twikoo .tk-button--primary.is-disabled,.twikoo .tk-button--primary.is-disabled:hover { color: #ffffffa1; background-color: #409eff80; border-color: #0000; }",
    ".twikoo .tk-button--text { color: #409eff; background: 0 0; border-color: #0000; }",
    ".twikoo .tk-button--text:not(.is-disabled):hover,.twikoo .tk-button--text:not(.is-disabled):focus { color: #66b1ff; background: 0 0; }",
    ".twikoo .tk-input__inner { box-sizing: border-box; border: 1px solid #9093994f; border-radius: 4px; height: 32px; }",
    ".twikoo .tk-input__inner:focus { border-color: #409eff; }",
    ".twikoo .tk-input-group__prepend { box-sizing: border-box; display: inline-flex; align-items: center; height: 32px; border: 1px solid #9093994f; }",
    ".twikoo .tk-button + .tk-button { margin-left: .5rem; }",
    ".twikoo .tk-comment { display: flex; flex-direction: row; margin-top: 1rem; }",
    ".twikoo .tk-avatar { text-align: center; border-radius: 5px; flex-shrink: 0; width: 2.5rem; height: 2.5rem; margin-right: 1rem; overflow: hidden; }",
    ".twikoo .tk-replies .tk-avatar { width: 1.6rem; height: 1.6rem; }",
    ".twikoo .tk-avatar img.tk-avatar-img { object-fit: cover; width: 100%; height: 100%; }",
    ".twikoo .tk-main { flex: 1; width: 0; }",
    ".twikoo .tk-meta { flex-wrap: wrap; align-items: baseline; gap: .25em; display: flex; }",
    ".twikoo .tk-actions { margin-left: 1em; display: none; }",
    ".twikoo .tk-comment:hover .tk-actions { display: inline; }",
    ".twikoo .tk-actions button { appearance: none; color: #409eff; cursor: pointer; background: 0 0; border: none; margin: 0; padding: 0; display: inline; }",
    ".twikoo .tk-actions button + button { margin-left: .25em; }",
    ".twikoo .tk-tag { background-color: #f2f6fc; padding: 0 .5em; font-size: .75em; display: inline-block; }",
    ".twikoo .tk-tag-green { color: #67c23a; background-color: #67c23a21; border: 1px solid #67c23a80; border-radius: 2px; }",
    ".twikoo .tk-tag-red { color: #f56c6c; background-color: #f56c6c21; border: 1px solid #f56c6c80; border-radius: 2px; }",
    ".twikoo .tk-tag-yellow { color: #e6a23c; background-color: #e6a23c21; border: 1px solid #e6a23c80; border-radius: 2px; }",
    ".twikoo .tk-sort-item { cursor: pointer; color: #409eff99; background: 0 0; border: 0; padding: 0; font-size: .75rem; }",
    ".twikoo .tk-sort-item.__active,.twikoo .tk-sort-item:focus { color: #409eff; }",
    ".twikoo .tk-content pre { max-width: 100%; overflow-x: auto; }",
    ".twikoo div.code-toolbar { position: relative; }",
    ".twikoo div.code-toolbar > .toolbar { position: absolute; top: 4px; right: 4px; display: flex; }",
    ".twikoo div.code-toolbar > .toolbar > .toolbar-item > span { border-radius: .3em; padding: 2px 4px; }",
    ".twikoo .tk-admin { color: #fff; background-color: #000000d9; }",
    ".OwO .OwO-body { color: #4a4a4a; background-color: #fff; border: 1px solid #9093994f; }",
    ".night .OwO .OwO-body { color: #fff; background-color: #4a4a4a; }",
  ].join("\\n");
  document.head.appendChild(style);

  window.twikoo = {
    async init({ el, path }) {
      const mount = typeof el === "string" ? document.querySelector(el) : el;
      if (!mount) return;
      mount.innerHTML = \`
        <div class="twikoo" data-mock-path="\${path}">
          <div class="tk-comments">
            <div class="tk-submit">
              <div class="tk-row">
                <div class="tk-avatar" style="width:40px;height:40px;"></div>
                <div class="tk-col">
                  <div class="tk-meta-input">
                    <div class="tk-input"><span class="tk-input-group__prepend">昵称</span><input class="tk-input__inner" placeholder="昵称" /></div>
                    <div class="tk-input"><span class="tk-input-group__prepend">邮箱</span><input class="tk-input__inner" placeholder="邮箱" /></div>
                    <div class="tk-input"><span class="tk-input-group__prepend">网址</span><input class="tk-input__inner" placeholder="网址" /></div>
                  </div>
                  <div class="tk-input"><textarea placeholder="发表评论"></textarea></div>
                </div>
              </div>
              <div class="tk-row actions">
                <div class="tk-row-actions-start">
                  <div class="OwO OwO-open">
                    <div class="OwO-body"><span>😀</span></div>
                  </div>
                </div>
                <button type="button" class="tk-button tk-preview tk-button--small"><span class="tk-button__label">预览</span></button>
                <button type="button" class="tk-button tk-send tk-button--primary tk-button--small is-disabled" disabled><span class="tk-button__label">发送</span></button>
              </div>
            </div>
            <div class="tk-comments-search">
              <div class="tk-input"><input class="tk-input__inner" placeholder="搜索评论" /></div>
              <button type="button" class="tk-button tk-button--primary tk-search-btn"><span class="tk-button__label">搜索</span></button>
              <button type="button" class="tk-button tk-button--text tk-reset-btn"><span class="tk-button__label">重置</span></button>
            </div>
            <div class="tk-comments-container">
              <div class="tk-comments-title">
                <span class="tk-comments-count">5 条评论</span>
                <div class="tk-comments-sort">
                  <button type="button" class="tk-sort-item __active">最新</button>
                  <button type="button" class="tk-sort-item">最早</button>
                </div>
                <span class="tk-icon __comments" data-test-tool-icon><svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="8"/></svg></span>
              </div>
              <div class="tk-comment tk-master">
                <div class="tk-avatar"><img class="tk-avatar-img" alt="avatar" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" /></div>
                <div class="tk-main">
                  <div class="tk-row">
                    <div class="tk-meta">
                      <strong>IceTeacher</strong>
                      <span class="tk-tag tk-tag-green">博主</span>
                      <span class="tk-tag tk-tag-red">置顶</span>
                      <span class="tk-tag tk-tag-yellow">审中</span>
                      <small class="tk-time"><time>2025-03-09</time></small>
                      <small class="tk-actions">
                        <button type="button">隐藏</button>
                        <button type="button">取消置顶</button>
                        <button type="button">删除</button>
                      </small>
                    </div>
                  </div>
                  <div class="tk-content">
                    <div class="code-toolbar">
                      <pre><code>title: '雨后初晴社'</code></pre>
                      <div class="toolbar"><div class="toolbar-item"><span>YAML</span></div></div>
                    </div>
                  </div>
                  <div class="tk-replies">
                    <div class="tk-comment">
                      <div class="tk-avatar"><span class="tk-avatar-img">C</span></div>
                      <div class="tk-main"><div class="tk-content"><p>回复测试</p></div></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="tk-admin-container">
              <div class="tk-admin">
                <div class="tk-panel">
                  <div class="tk-admin-config">
                    <div class="tk-input"><input class="tk-input__inner" value="雨后初晴社" /></div>
                    <div class="tk-input"><textarea class="tk-input__inner">备注内容</textarea></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      \`;
    },
  };
})();
`;
