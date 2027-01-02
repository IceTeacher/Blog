export type SocialIconKey = "qq" | "github" | "mail";

export interface ProfileLink {
  name: string;
  icon: SocialIconKey;
  url: string;
}

export interface ProfileConfig {
  avatar?: string;
  name: string;
  bio?: string;
  links: ProfileLink[];
}

/** 侧栏、页脚、作者署名及联系方式共用的个人资料。 */
export const profileConfig: ProfileConfig = {
  avatar: "assets/images/avatar.jpg",
  name: "宇文Teacher",
  bio: "雨中，听雨声轻灵。雨后，赏水木清华。聆听这广阔天地，感受那动人瞬间。",
  links: [
    {
      name: "QQ",
      icon: "qq",
      url: "http://wpa.qq.com/msgrd?v=3&uin=897431372&site=qq&menu=yes",
    },
    {
      name: "GitHub",
      icon: "github",
      url: "https://github.com/IceTeacher",
    },
  ],
};
