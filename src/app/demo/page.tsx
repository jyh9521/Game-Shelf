import { PlayPicker } from "@/components/play-picker";
import { demoGames } from "@/lib/demo-collection";
export default function DemoPage() {
  return <main className="demo-shell"><header className="demo-header"><b className="wordmark">GameShelf</b><span>演示收藏</span><a href="/">进入我的游戏库 →</a></header>
    <PlayPicker demoGames={demoGames}/></main>;
}
