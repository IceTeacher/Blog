import { profileConfig } from "../site/profile";
import { siteConfig } from "../site/metadata";

/**
 * 友情链接配置与本站互换信息（增删改友链只需编辑此文件）
 */

export interface FriendLinkItem {
  title: string;
  imgurl: string;
  desc: string;
  siteurl: string;
}

export const friendLinks: FriendLinkItem[] = [
  {
    title: "AULyPcのBlog",
    imgurl: "https://blog.aulypc0x0.online/favicon/favicon_amiya.webp",
    desc: "今日も生きててえらい ☁",
    siteurl: "https://blog.aulypc0x0.online",
  },
  {
    title: "伊卡的记事本",
    imgurl: "https://ikamusume7.org/avatar.webp",
    desc: "又菜又爱学",
    siteurl: "https://ikamusume7.org",
  },
  {
    title: "祈杰のblog",
    imgurl: "https://oss.qijieya.cn/1/hutao_hai.gif",
    desc: "英桀们的谢幕 必须盛大而壮丽",
    siteurl: "https://qijieya.cn",
  },
  {
    title: "苏晓晴",
    imgurl: "https://q2.qlogo.cn/headimg_dl?dst_uin=3074193836&spec=100",
    desc: "一个温馨的技术博客",
    siteurl: "https://www.toubiec.cn",
  },
  {
    title: "宇阳",
    imgurl: "https://q1.qlogo.cn/g?b=qq&nk=3311118881&s=640",
    desc: "记录所学知识，缩短和大神的差距！",
    siteurl: "https://liuyuyang.net",
  },
  {
    title: "MingBlog",
    imgurl: "https://mingblog.site/favicon.svg",
    desc: "记录日常生活、城市影像、旅行与观察，以及认真看过、读过和听过的作品。",
    siteurl: "https://mingblog.site",
  },
  {
    title: "小坤哥哥博客",
    imgurl: "https://xkbk.cn/logo.svg",
    desc: "记录技术分享、生活点滴和日常折腾。",
    siteurl: "https://xkbk.cn",
  },
  {
    title: "Kr.Zhan",
    imgurl: "https://weavatar.com/avatar/66eb9d166e7d453d0cc9a01e460860df84d8b8b5683869607e58fbcf58b32f95?s=160",
    desc: "KKrr233",
    siteurl: "https://site.wkr-dev.top",
  },
  {
    title: "逐月星屿",
    imgurl: "https://cuiyouxin.cn/wp-content/uploads/2026/09/cuiyouxin.png",
    desc: "不求一跃千里，但求日进一步",
    siteurl: "https://cuiyouxin.cn/",
  },
  {
    title: "KnowledgeCore",
    imgurl: "https://happyladysauce.cn/api/v1/files/12a08c06-785f-47b3-adea-9d637ae2bbbb/bytes",
    desc: "欢迎来到 KnowledgeCore，这是我写代码、做实验和整理学习笔记的地方。",
    siteurl: "https://happyladysauce.cn",
  },
  {
    title: "且听书吟",
    imgurl: "/images/friends/yufan-logo.svg",
    desc: "诗与梦想的远方",
    siteurl: "https://yufan.me",
  },
];

/**
 * 本站友链互换信息（复用站点与个人资料配置，避免文案重复维护）
 */
export const siteExchangeProfile = {
  title: siteConfig.title,
  imgurl: "https://resource.rainafter.cn/img/avatar.jpg",
  desc: profileConfig.bio ?? siteConfig.subtitle,
  siteurl: "https://www.rainafter.cn",
  email: "Ice.Teacher@Outlook.com",
} as const;
