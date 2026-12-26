// Editorial topic tags, independent of HSK lesson membership. Untagged words
// remain available in their lessons and the full dictionary.
export const TOPICS = [
  {id:'food',label:'Еда и напитки',words:'水 茶 咖啡 牛奶 米饭 菜 水果 苹果 香蕉 西瓜 葡萄 面条 鸡蛋 面包 饺子 包子 肉 羊肉 牛肉 鱼 鸡肉 蔬菜 啤酒 果汁 饮料 糖 盐 油 饭馆 餐厅 吃 喝 饿 饱 好吃 甜 酸 辣 苦 咸'},
  {id:'people',label:'Люди и семья',words:'人 我 你 您 他 她 我们 你们 他们 爸爸 妈妈 儿子 女儿 老师 学生 同学 朋友 先生 小姐 医生 哥哥 姐姐 弟弟 妹妹 丈夫 妻子 孩子 男人 女人 奶奶 爷爷 同事 客人 邻居 家庭 亲戚 孙子 孙女'},
  {id:'time',label:'Время и числа',words:'一 二 三 四 五 六 七 八 九 十 零 百 千 万 两 年 月 日 号 星期 今天 明天 昨天 现在 时候 点 分钟 上午 中午 下午 晚上 早上 时间 小时 去年 明年 周末 生日 早晨 季节 春 夏 秋 冬 以前 以后 刚才 最近'},
  {id:'travel',label:'Транспорт и поездки',words:'出租车 飞机 火车 公共汽车 自行车 地铁 船 车 车站 机场 火车站 路 出租车 旅游 旅行 票 护照 行李 宾馆 酒店 房间 地图 司机 开车 坐 航班 起飞 乘坐 到达 出发 交通 十字路口 红绿灯 高速公路'},
  {id:'work',label:'Учёба и работа',words:'工作 学习 学校 学生 老师 同学 书 写 读 汉语 汉字 中文 课 考试 作业 教室 办公室 公司 电脑 会议 经理 同事 上班 下班 大学 成绩 练习 复习 预习 铅笔 词典 词语 句子 语法 数学 历史 语言 知识 专业 毕业'},
  {id:'life',label:'Дом и повседневность',words:'家 桌子 椅子 杯子 电视 电视机 手机 电脑 衣服 钱 买 卖 商店 超市 东西 住 睡觉 起床 洗澡 刷牙 厨房 卫生间 客厅 房间 门 窗户 床 灯 冰箱 空调 洗衣机 钥匙 鞋 袜子 裤子 帽子 手表 雨伞 眼镜'},
].map(topic=>({...topic,words:new Set(topic.words.split(' '))}));
export function topicWords(pool, id) {
  const topic=TOPICS.find(t=>t.id===id);
  return topic ? pool.filter(w=>topic.words.has(w.hanzi)) : pool;
}
