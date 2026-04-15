
class VirtualScroller {
    constructor(container, options = {}) {
        this.container = container;
        this.itemHeight = options.itemHeight || 20;
        this.renderItem = options.renderItem || ((item) => `<div>${item}</div>`);
        this.items = [];
        this.visibleItems = [];

        // Internal elements
        this.scroller = document.createElement('div');
        this.scroller.className = 'vs-viewport';
        this.scroller.style.position = 'relative';
        this.scroller.style.height = '100%';
        this.scroller.style.overflowY = 'auto';

        this.content = document.createElement('div');
        this.content.className = 'vs-content';
        this.content.style.position = 'absolute';
        this.content.style.width = '100%';

        this.spacer = document.createElement('div');
        this.spacer.className = 'vs-spacer';
        this.spacer.style.width = '1px';
        this.spacer.style.visibility = 'hidden';

        this.scroller.appendChild(this.spacer);
        this.scroller.appendChild(this.content);
        this.container.appendChild(this.scroller);

        this.scroller.onscroll = () => this.onScroll();

        // Handle container resizing
        if (window.ResizeObserver) {
            this.resizeObserver = new ResizeObserver(() => this.render());
            this.resizeObserver.observe(this.container);
        }
    }

    setItems(items) {
        this.items = items;
        this.updateHeight();
        this.render();
    }

    appendItems(newItems) {
        this.items = this.items.concat(newItems);
        this.updateHeight();
        this.render();
    }

    updateHeight() {
        this.spacer.style.height = `${this.items.length * this.itemHeight}px`;
    }

    onScroll() {
        this.render();
    }

    render() {
        const scrollTop = this.scroller.scrollTop;
        const viewportHeight = this.scroller.clientHeight;

        const startIndex = Math.max(0, Math.floor(scrollTop / this.itemHeight) - 5);
        const endIndex = Math.min(this.items.length - 1, Math.ceil((scrollTop + viewportHeight) / this.itemHeight) + 5);

        // Shift content div to keep it in view
        this.content.style.top = `${startIndex * this.itemHeight}px`;

        let html = '';
        for (let i = startIndex; i <= endIndex; i++) {
            html += this.renderItem(this.items[i]);
        }

        this.content.innerHTML = html;
    }

    scrollToBottom() {
        this.scroller.scrollTop = this.scroller.scrollHeight;
    }

    isAtBottom() {
        const threshold = 50;
        return this.scroller.scrollHeight - this.scroller.scrollTop <= this.scroller.clientHeight + threshold;
    }

    scrollToIndex(index) {
        const targetTop = index * this.itemHeight;
        const viewTop = this.scroller.scrollTop;
        const viewBottom = viewTop + this.scroller.clientHeight;
        const buffer = this.itemHeight * 2;
        if (targetTop < viewTop + buffer) {
            this.scroller.scrollTop -= this.itemHeight;
        } else if (targetTop + this.itemHeight > viewBottom - buffer) {
            this.scroller.scrollTop += this.itemHeight;
        }
    }
}

window.VirtualScroller = VirtualScroller;
