# moodle-offline-exporter

把一门 Moodle 课程保存成离线网页的 Chrome / Edge 扩展（电脑版）。外观和原网页几乎一样，文件按章节和活动分类，可以直接打开。

*A Chrome/Edge extension that saves a whole Moodle course as a browsable offline copy. The interface is in Chinese.*

## 安装

1. 在 GitHub 页面点 Code → Download ZIP，解压到一个不会删掉的文件夹。
2. 打开 `chrome://extensions`（Edge 是 `edge://extensions`），开启「开发者模式」。
3. 点「加载已解压的扩展程序」，选择有 `manifest.json` 的那个文件夹。

## 使用

1. 登录 Moodle，打开要导出的课程。
2. 点工具栏上的扩展图标，再点中间的大按钮，允许访问 Moodle，然后选择保存位置。如果授权后没有弹出文件夹选择，再点一次按钮。
3. 等圆环走完。中途别关导出进度页，也别关它打开的两个工作标签页。
4. 打开课程文件夹里的 `index.html`。

开始前可以选：保存外部网站的图片（需要允许访问所有网站）、包括 Lección 和 SCORM、跳过大于某个大小的文件。
圆环变成锁的图标表示登录过期或断网：点它登录 Moodle，回到这个页面就会自动继续。

## 得到什么

```
课程名/
  index.html      课程首页
  files/          PDF、Word、视频等，按章节和活动分类
  pages/          论坛、测验回顾、作业、成绩等页面
  assets/         样式和图标
  导出报告.html    失败、跳过和外部的内容
  导出数据.json    再次导出时用来跳过已下载的文件
```

再次导出到同一个位置，页面会更新，已下载的文件基本不会重新下载。登录中途过期会暂停，重新登录后可以继续。

## 不能离线的内容

- YouTube、Drive、Teams 等外部网站上的内容，报告里有链接清单。
- H5P 只保存画面，不能作答。
- Lección 和 SCORM 默认跳过，因为打开可能会开始计时。

## 隐私

- 使用浏览器里已登录的状态，不读取密码，也不把数据发送到别处。
- 只打开你本来就能看到的页面，不提交或修改内容。Moodle 会像平时一样留下访问记录。
- 导出的副本里有老师的材料、你的成绩和论坛里同学的名字，请不要公开分享。

## 测试情况

在 Moodle 4.5 的默认主题（Boost）上测试过。其他版本和主题可能需要调整。

## 代码结构

| 文件 | 作用 |
| --- | --- |
| `background.js` | 点击图标时识别课程 |
| `app.html` `app.css` `app.js` `icons/` | 导出界面和图标 |
| `rules.js` | 哪些链接可以打开（白名单），以及文件命名 |
| `crawler.js` | 抓取、下载、改写链接 |
| `capture.js` | 在 Moodle 页面里等待加载并保存画面 |
| `offline.js` | 离线副本里的折叠、菜单等交互 |
| `tests/` | 自动测试，使用扩展时不需要 |
