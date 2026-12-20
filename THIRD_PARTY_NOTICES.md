# 第三方说明

学习通接口和页面解析参考以下公开项目。实现仅访问已登录账号可访问的课程页面及其提供的下载接口。

- Cfeat/chaoxing_mooc_downloader：课程列表、资料区参数与 `toOpen` 模板解析参考。https://github.com/Cfeat/chaoxing_mooc_downloader
- Fiatnorm/Chaoxing-PDF-Dumper：章节列表、卡片与 ananas/status 接口参考。https://github.com/Fiatnorm/Chaoxing-PDF-Dumper
- DanMo661/xuexitong-cli：课程 workEnc 作业入口及作业列表接口参考。https://github.com/DanMo661/xuexitong-cli
- fqy9242/chaoxing-question-extractor：参考公开的题目 DOM 字段名称，未复用其代码。https://github.com/fqy9242/chaoxing-question-extractor

依赖包 linkedom 与 playwright-core 的原始许可证随 npm 包保留在 node_modules 中，版本固定于 package-lock.json。

## chaoxing_mooc_downloader

MIT License

Copyright (c) 2026

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Chaoxing-PDF-Dumper

MIT License

Copyright (c) 2026 Fiatnorm

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
