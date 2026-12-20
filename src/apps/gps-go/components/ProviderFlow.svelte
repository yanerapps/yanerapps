<script lang="ts">
  import { onMount } from 'svelte';
  import { providerJunctions } from '../scripts/provider-layout';

  let root: SVGSVGElement;
  let paths: string[] = $state([]);

  // Follow the real text boxes as type, layout and orientation change.
  onMount(() => {
    const group = root.closest('[data-flow-wrapper]');
    const source = group?.querySelector('[data-flow-source]');
    const target = group?.querySelector('[data-flow-target]');
    const providers = [...(group?.querySelectorAll('[data-flow-provider]') ?? [])];
    if (!source || !target || !providers.length) return;
    const observer = new ResizeObserver(() => {
      const bounds = root.getBoundingClientRect();
      const box = (el: Element) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return { x: left - bounds.left, y: top - bounds.top, width, height };
      };
      const start = box(source);
      const end = box(target);
      const items = providers.map(box);
      const vertical = end.y > start.y + start.height;
      const { fork, merge } = providerJunctions(start, end, items, vertical);
      paths = items.map(({ x, y, width, height }) => {
        const midX = x + width / 2;
        const midY = y + height / 2;
        if (vertical) {
          return `M${fork.x} ${start.y + start.height} V${fork.y} C${fork.x} ${y} ${midX} ${fork.y} ${midX} ${y} M${midX} ${y + height} C${midX} ${merge.y} ${merge.x} ${y + height} ${merge.x} ${merge.y} V${end.y}`;
        }
        return `M${start.x + start.width} ${fork.y} H${fork.x} C${x} ${fork.y} ${fork.x} ${midY} ${x} ${midY} M${x + width} ${midY} C${merge.x} ${midY} ${x + width} ${merge.y} ${merge.x} ${merge.y} H${end.x}`;
      });
    });
    [root, source, target, ...providers].forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  });
</script>

<svg bind:this={root} aria-hidden="true" fill="none">
  {#each paths as d (d)}
    <path {d} stroke="var(--line-2)" stroke-width="2" />
    <path {d} class="signal" stroke="var(--accent)" stroke-width="2.5" />
  {/each}
</svg>

<style>
  svg {
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .signal {
    stroke-dasharray: 8 48;
    stroke-linecap: round;
    animation: route 2.4s linear 2;
  }
  @keyframes route {
    to {
      stroke-dashoffset: -56;
    }
  }
</style>
