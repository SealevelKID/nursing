// 儲存原始資料與目前篩選狀態
let allNursingHomes = [];
let currentType = '全部';
let showAvailableOnly = false;

// 【新增】：文字搜尋狀態
let searchKeyword = '';      // 清理後的搜尋關鍵字（忽略所有數字）
let searchMode = 'name';     // 'name'（名稱）或 'address'（地址）
let searchScope = 'all';     // 'all'（全臺範圍）或 'city'（縣市範圍）
let isComposing = false;     // 偵測中文輸入法組字狀態

// 【新增】：分頁狀態與每頁筆數
let currentPage = 1;
const itemsPerPage = 10;

// =========================================
// 【新增】：搜尋文字清理與精簡索引函式
// =========================================
function normalizeSearchInput(text) {
    if (!text) return '';
    // 統一「台→臺」，並忽略所有半形／全形數字與空白
    return text.replace(/台/g, '臺').replace(/[0-9０-９\s]/g, '');
}

function getSearchableName(name) {
    if (!name) return '';
    let s = name.replace(/台/g, '臺');

    // 1. 排除各縣市名（含縣立／市立）與臺灣省
    s = s.replace(/(?:臺北市|新北市|桃園市|臺中市|臺南市|高雄市|基隆市|新竹市|嘉義市|新竹縣|苗栗縣|彰化縣|南投縣|雲林縣|嘉義縣|屏東縣|宜蘭縣|花蓮縣|臺東縣|澎湖縣|金門縣|連江縣|臺灣省)立?/g, '');

    // 2. 排除括號內的型別或委託經營說明（保留如「戊山園」等專屬別名）
    s = s.replace(/[\(（][^\)）]*(?:型|委託|經營管理)[\)）]/g, '');

    // 3. 排除高重複的制式機構詞彙（由長到短比對，避免誤切核心名稱）
    const boilerplatePattern = /(?:衛生福利部|市政府社會局|縣政府社會處|市政府委託|縣政府委託|政府委託|委託|經營管理|承辦|社會福利慈善事業基金會|社會福利慈善基金會|公益慈善事業基金會|社會福利基金會|慈善事業基金會|福利基金會|基金會|醫療財團法人|長照社團法人|財團法人|社團法人|附設|私立|公立|市立|縣立|老人長期照顧中心|老人長期照顧機構|老人長期照護中心|老人長期照護機構|長期照顧中心|長期照顧機構|長期照護中心|長期照護機構|社區老人安養護中心|社區老人養護中心|社區養護中心|老人安養護中心|老人安養中心|老人養護中心|老人養護之家|老人養護院|老人養護所|老人療養所|老人之家|安養中心|養護中心|養護之家|養護院|養護所|療養院|療養所|安老院|安老所|敬老院|老人|中心|之家|機構)/g;
    s = s.replace(boilerplatePattern, '');

    // 4. 去除殘留括號、數字與空白
    s = s.replace(/[\(（\)）0-9０-９\s]/g, '');

    // 防呆：若極端情況濾完變空，退回以原名稱（去數字與空白）比對
    return s || normalizeSearchInput(name);
}

// 【新增】：地址搜尋專用常數與清理工具
const BROAD_ADDRESS_SINGLE_CHARS = new Set(['路', '街', '巷', '里', '村', '段']);
const CITY_PREFIX_REGEX = /^(?:臺北市|新北市|桃園市|臺中市|臺南市|高雄市|基隆市|新竹市|嘉義市|新竹縣|苗栗縣|彰化縣|南投縣|雲林縣|嘉義縣|屏東縣|宜蘭縣|花蓮縣|臺東縣|澎湖縣|金門縣|連江縣)(?:.{1,3}?[區鄉鎮市])?/;

function toHalfWidthDigits(text) {
    return text.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
}

function stripAddressNoise(text) {
    if (!text) return '';
    let s = toHalfWidthDigits(text.replace(/台/g, '臺'));
    // 移除「數字+巷／段」（保留無數字的命名巷段如：聖德巷、三林段）
    s = s.replace(/\d+\s*[巷段]/g, '');
    // 移除「中文數字+樓／層／鄰」（如：三樓、二層、十三鄰）
    s = s.replace(/[一二三四五六七八九十]+\s*[樓層鄰]/g, '');
    // 移除數字、純門牌／樓層字詞與常見地址符號、空白
    s = s.replace(/[0-9號樓層Ff弄鄰之附\-－、,\.~～\(\)（）&＆\s]/g, '');
    return s;
}

function getExactAddress(item) {
    if (!item || !item.address || item.address === '無地址資料') return '';
    let s = toHalfWidthDigits(item.address.replace(/台/g, '臺'));

    // 方案 B：去除縣市與鄉鎮市區，保留原地址欄（含門牌與樓層供精準比對）
    const region = `${item.city || ''}${item.district && item.district !== '未知區' ? item.district : ''}`;
    if (region) s = s.replace(region, '');
    if (item.city) s = s.replace(item.city, '');
    if (item.district && item.district !== '未知區' && s.startsWith(item.district)) {
        s = s.slice(item.district.length);
    }

    return s.replace(/\s+/g, '');
}

function getSearchableAddress(item) {
    return stripAddressNoise(getExactAddress(item));
}

function normalizeExactAddressInput(text) {
    if (!text) return '';
    let s = toHalfWidthDigits(text.replace(/台/g, '臺')).replace(/\s+/g, '');
    // 若使用者貼上含郵遞區號或縣市區的完整地址，自動去掉前綴方便精準比對
    s = s.replace(/^\d{3,5}/, '').replace(CITY_PREFIX_REGEX, '');
    return s;
}

function normalizeAddressFallbackInput(text) {
    return stripAddressNoise(normalizeExactAddressInput(text));
}

function hasAddressDetail(text) {
    if (!text) return false;
    return /[0-9０-９號樓層Ff弄鄰之附]/.test(text) || /[一二三四五六七八九十]+[樓層鄰]/.test(text);
}

// 開啟彈窗
function openCallModal(event, name, tel) {
    event.preventDefault(); // 阻止預設跳轉
    event.stopPropagation(); // 防止卡片展開/收合
    document.getElementById('modalHomeName').textContent = name;
    document.getElementById('confirmCallBtn').href = `tel:${tel}`;
    document.getElementById('callModal').classList.add('active');
}

// 關閉彈窗
function closeCallModal() {
    document.getElementById('callModal').classList.remove('active');
}

// 【任務一新增】：開啟政府連結彈窗
function openGovLinksModal() {
    document.getElementById('govLinksModal').classList.add('active');
}

// 【任務一新增】：關閉政府連結彈窗
function closeGovLinksModal() {
    document.getElementById('govLinksModal').classList.remove('active');
}

// 【新增】：開啟與關閉「圖式與照護類型說明」彈窗
function openLegendModal() {
    document.getElementById('legendModal').classList.add('active');
}

function closeLegendModal() {
    document.getElementById('legendModal').classList.remove('active');
}

document.addEventListener('DOMContentLoaded', () => {
    // 綁定取消按鈕與點擊黑底關閉彈窗
    document.getElementById('cancelCallBtn').addEventListener('click', closeCallModal);
    document.getElementById('callModal').addEventListener('click', (e) => {
        if (e.target.id === 'callModal') closeCallModal();
    });

    // 【升級任務】：綁定政府連結按鈕 (支援手機版第1次提示，第2次開啟)
    const govBtn = document.getElementById('govLinksBtn');
    const govTooltip = document.getElementById('govTooltip');
    const closeGovBtn = document.getElementById('closeGovLinksBtn');
    const govModal = document.getElementById('govLinksModal');

    govBtn.addEventListener('click', (e) => {
        e.stopPropagation(); 
        
        // 【修改】：嚴格只認螢幕寬度，小於等於 600px 才是手機版
        const isMobile = window.innerWidth <= 600;
        
        if (isMobile) {
            // 手機模式：判斷 tooltip 狀態
            if (!govTooltip.classList.contains('active')) {
                // 第 1 次點擊：展開提示框
                govTooltip.classList.add('active');
            } else {
                // 第 2 次點擊：開啟面板並收合提示框
                openGovLinksModal();
                govTooltip.classList.remove('active');
            }
        } else {
            // 電腦模式：點擊直接開啟面板
            openGovLinksModal();
        }
    });

    // 貼心防呆：點擊網頁其他空白處，自動收起 tooltip
    document.addEventListener('click', () => {
        if (govTooltip.classList.contains('active')) {
            govTooltip.classList.remove('active');
        }
    });

    // 綁定關閉按鈕與點擊黑底關閉彈窗
    closeGovBtn.addEventListener('click', closeGovLinksModal);
    govModal.addEventListener('click', (e) => {
        if (e.target.id === 'govLinksModal') closeGovLinksModal();
    });

    // 【新增】：綁定左上角「圖式說明」按鈕（電腦／手機皆點擊一次直接開啟）
    const legendBtn = document.getElementById('legendBtn');
    const closeLegendBtn = document.getElementById('closeLegendBtn');
    const legendModal = document.getElementById('legendModal');

    if (legendBtn) {
        legendBtn.addEventListener('click', openLegendModal);
    }
    if (closeLegendBtn) {
        closeLegendBtn.addEventListener('click', closeLegendModal);
    }
    if (legendModal) {
        legendModal.addEventListener('click', (e) => {
            if (e.target.id === 'legendModal') closeLegendModal();
        });
    }

    // 【緊急修復】：補回這兩行！呼叫初始化函數，並關閉 DOMContentLoaded 區塊
    initApp();
});

async function initApp() {
    try {
        const response = await fetch('data.json');
        if (!response.ok) throw new Error('網路回應異常');

        const rawData = await response.json();

        // 預先為每筆機構建立精簡搜尋索引（不影響原本完整 name 與 address 顯示）
        allNursingHomes = rawData.map(item => ({
            ...item,
            _searchName: getSearchableName(item.name),
            _searchAddress: getSearchableAddress(item),
            _exactAddress: getExactAddress(item)
        }));

        // 新增：抓取第一筆資料的更新年月，顯示在標題旁 (項目二)
        if (allNursingHomes.length > 0 && allNursingHomes[0].update) {
            document.getElementById('globalUpdateTime').textContent = `資料更新：${allNursingHomes[0].update}`;
        }

        initCitySelect();
        setupEventListeners();

        document.getElementById('resultsList').innerHTML = '<div class="status-msg">請選擇縣市，或直接輸入關鍵字查詢</div>';

    } catch (error) {
        console.error('讀取資料失敗:', error);
        document.getElementById('resultsList').innerHTML = '<div class="status-msg">資料載入失敗，請確認 data.json 是否存在。</div>';
    }
}

function initCitySelect() {
    const citySelect = document.getElementById('citySelect');
    // 從資料庫抓出所有不重複的縣市名單
    const cities = [...new Set(allNursingHomes.map(item => item.city))].filter(city => city !== "");

    // 定義五大區域對照表 (包含您指定的離島地區)
    const regionMap = {
        "北部地區": ["基隆市", "臺北市", "新北市", "桃園市", "新竹市", "新竹縣", "宜蘭縣"],
        "中部地區": ["苗栗縣", "臺中市", "彰化縣", "南投縣", "雲林縣"],
        "南部地區": ["嘉義市", "嘉義縣", "臺南市", "高雄市", "屏東縣"],
        "東部地區": ["花蓮縣", "臺東縣"],
        "離島地區": ["澎湖縣", "金門縣", "連江縣"]
    };

    citySelect.innerHTML = '<option value="">選擇縣市</option>';

    // 依序建立 optgroup 並將對應的縣市塞進去
    for (const [regionName, cityList] of Object.entries(regionMap)) {
        // 先篩選出這個區域中，實際「有出現在 JSON 資料庫裡」的縣市
        const availableCities = cityList.filter(city => cities.includes(city));

        // 如果這個區域有資料，才建立下拉選單群組 (避免出現空的分隔線)
        if (availableCities.length > 0) {
            const optgroup = document.createElement('optgroup');
            optgroup.label = `── ${regionName} ──`; // 設定群組標題 (瀏覽器會自動反灰/加粗且無法被點選)

            availableCities.forEach(city => {
                // 新增：計算該縣市狀態為「營業中」的機構數量 (項目一)
                const count = allNursingHomes.filter(item => item.city === city && item.status === "營業中").length;

                const option = document.createElement('option');
                option.value = city;
                option.textContent = `${city} (${count}家)`; // 動態注入數量
                optgroup.appendChild(option);
            });

            citySelect.appendChild(optgroup);
        }
    }
}

function updateDistrictSelect(selectedCity) {
    const districtSelect = document.getElementById('districtSelect');
    districtSelect.innerHTML = '<option value="">全區 (不限行政區)</option>';

    if (!selectedCity) {
        districtSelect.disabled = true;
        return;
    }

    const cityData = allNursingHomes.filter(item => item.city === selectedCity);
    const districts = [...new Set(cityData.map(item => item.district))].filter(dist => dist !== "未知區");

    districts.forEach(district => {
        // 新增：計算該行政區狀態為「營業中」的機構數量 (項目一)
        const count = cityData.filter(item => item.district === district && item.status === "營業中").length;

        const option = document.createElement('option');
        option.value = district;
        option.textContent = `${district} (${count}家)`; // 動態注入數量
        districtSelect.appendChild(option);
    });

    districtSelect.disabled = false;
}

// 【修改】：統一畫面更新入口（整合名稱／地址防呆規則與搜尋範圍）
function updateView() {
    const citySelect = document.getElementById('citySelect');
    const districtSelect = document.getElementById('districtSelect');
    const searchInput = document.getElementById('searchInput');
    const resultsList = document.getElementById('resultsList');
    const paginationContainer = document.getElementById('paginationContainer');

    const selectedCity = citySelect ? citySelect.value : '';
    const selectedDistrict = districtSelect ? districtSelect.value : '';
    const rawInput = searchInput ? searchInput.value.trim() : '';

    if (rawInput.length > 0) {
        if (searchMode === 'address') {
            const addrFallbackKey = normalizeAddressFallbackInput(rawInput);

            // 地址邊界 1：只輸入數字或純門牌／樓層字詞（如：123、號、3樓、5弄）
            if (addrFallbackKey.length === 0) {
                resultsList.innerHTML = '<div class="status-msg">地址搜尋會自動忽略數字與門牌／樓層字詞，請輸入路名或村里關鍵字</div>';
                paginationContainer.innerHTML = '';
                return;
            }

            // 地址邊界 2：僅輸入過廣單字（路、街、巷、里、村、段）須滿 2 字以上
            if (addrFallbackKey.length === 1 && BROAD_ADDRESS_SINGLE_CHARS.has(addrFallbackKey)) {
                resultsList.innerHTML = `<div class="status-msg">「${addrFallbackKey}」字詞範圍過廣，請輸入 2 個字以上（如：中正路、聖德巷、東里）</div>`;
                paginationContainer.innerHTML = '';
                return;
            }
        } else {
            // 名稱邊界：只輸入數字（過濾後沒有剩餘文字）
            if (normalizeSearchInput(rawInput).length === 0) {
                resultsList.innerHTML = '<div class="status-msg">搜尋會自動忽略數字，請輸入文字關鍵字</div>';
                paginationContainer.innerHTML = '';
                return;
            }
        }

        // 共用邊界：選擇「縣市範圍」但尚未選擇縣市
        if (searchScope === 'city' && !selectedCity) {
            resultsList.innerHTML = '<div class="status-msg">請先選擇上方縣市，或切換為「全臺範圍」搜尋</div>';
            paginationContainer.innerHTML = '';
            return;
        }
    } else if (!selectedCity) {
        // 搜尋框為空且未選縣市時，顯示預設提示
        resultsList.innerHTML = '<div class="status-msg">請選擇縣市，或直接輸入關鍵字查詢</div>';
        paginationContainer.innerHTML = '';
        return;
    }

    renderCards(selectedCity, selectedDistrict);
}

function setupEventListeners() {
    const citySelect = document.getElementById('citySelect');
    const districtSelect = document.getElementById('districtSelect');
    const resultsList = document.getElementById('resultsList');
    const searchInput = document.getElementById('searchInput');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const modeBtns = document.querySelectorAll('.search-mode-btn');
    const scopeBtns = document.querySelectorAll('.search-scope-btn');

    citySelect.addEventListener('change', (e) => {
        const selectedCity = e.target.value;
        updateDistrictSelect(selectedCity);

        // 若搜尋中主動切換縣市，自動切至「縣市範圍」讓選單即時生效
        if (selectedCity && searchKeyword.length > 0 && searchScope !== 'city') {
            searchScope = 'city';
            scopeBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-scope') === 'city'));
        }

        currentPage = 1;
        updateView();
    });

    districtSelect.addEventListener('change', () => {
        if (citySelect.value && searchKeyword.length > 0 && searchScope !== 'city') {
            searchScope = 'city';
            scopeBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-scope') === 'city'));
        }
        currentPage = 1;
        updateView();
    });

    // 【新增】：即時文字搜尋（輸入 1 字即觸發，相容中文組字）
    if (searchInput) {
        const handleSearchChange = () => {
            const rawVal = searchInput.value;
            if (clearSearchBtn) {
                clearSearchBtn.style.display = rawVal.length > 0 ? 'inline-flex' : 'none';
            }
            searchKeyword = normalizeSearchInput(rawVal);
            currentPage = 1;
            updateView();
        };

        searchInput.addEventListener('compositionstart', () => {
            isComposing = true;
        });

        searchInput.addEventListener('compositionend', () => {
            isComposing = false;
            handleSearchChange();
        });

        searchInput.addEventListener('input', () => {
            if (!isComposing) {
                handleSearchChange();
            }
        });
    }

    // 【新增】：清除搜尋按鈕
    if (clearSearchBtn && searchInput) {
        clearSearchBtn.addEventListener('click', () => {
            searchInput.value = '';
            searchKeyword = '';
            clearSearchBtn.style.display = 'none';
            currentPage = 1;
            updateView();
            searchInput.focus();
        });
    }

    // 【新增】：切換搜尋目標（名稱／地址）
    modeBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            modeBtns.forEach(b => b.classList.remove('active'));
            e.currentTarget.classList.add('active');
            searchMode = e.currentTarget.getAttribute('data-mode');

            if (searchInput) {
                searchInput.placeholder = searchMode === 'name'
                    ? '輸入機構名稱關鍵字（如：宏安）...'
                    : '輸入路名或村里關鍵字（不含縣市與數字，如：中正路）...';
            }

            if (searchInput && searchInput.value.trim().length > 0) {
                currentPage = 1;
                updateView();
            }
        });
    });

    // 【新增】：切換搜尋範圍（全臺範圍／縣市範圍）
    scopeBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            scopeBtns.forEach(b => b.classList.remove('active'));
            e.currentTarget.classList.add('active');
            searchScope = e.currentTarget.getAttribute('data-scope');

            if (searchInput && searchInput.value.trim().length > 0) {
                currentPage = 1;
                updateView();
            }
        });
    });

    const filterBtns = document.querySelectorAll('.type-btn');
    filterBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            filterBtns.forEach(b => b.classList.remove('active'));
            e.currentTarget.classList.add('active');
            currentType = e.currentTarget.getAttribute('data-type');

            currentPage = 1;
            updateView();
        });
    });

    const availableBtn = document.getElementById('availableOnlyBtn');
    if (availableBtn) {
        availableBtn.addEventListener('click', (e) => {
            showAvailableOnly = !showAvailableOnly;
            e.currentTarget.classList.toggle('active', showAvailableOnly);

            currentPage = 1;
            updateView();
        });
    }

    resultsList.addEventListener('click', (e) => {
        const card = e.target.closest('.home-card');
        // 避免點擊按鈕或超連結時觸發卡片收折
        if (card && !e.target.closest('.action-btn') && !e.target.closest('.tax-link')) {
            card.classList.toggle('is-expanded');
        }
    });
}

function renderCards(city, district) {
    const resultsList = document.getElementById('resultsList');
    const searchInput = document.getElementById('searchInput');
    const rawInput = searchInput ? searchInput.value.trim() : '';
    const isSearching = rawInput.length > 0;
    const useCityFilter = !isSearching || searchScope === 'city';

    // 1. 先套用縣市、行政區、營業狀態、類型與可入住條件
    const baseFiltered = allNursingHomes.filter(item => {
        const matchCity = useCityFilter ? (item.city === city) : true;
        const matchDistrict = useCityFilter ? ((district === "") ? true : (item.district === district)) : true;
        const matchStatus = item.status === "營業中";
        const matchType = (currentType === '全部') || (item.types && item.types.includes(currentType));
        const matchAvailable = showAvailableOnly ? (item.available_beds > 0) : true;

        return matchCity && matchDistrict && matchStatus && matchType && matchAvailable;
    });

    // 2. 再依搜尋模式篩選（地址模式：先精準門牌比對，查無再自動退回相似路名）
    let filteredData = baseFiltered;
    let fallbackNoticeText = '';

    if (isSearching) {
        if (searchMode === 'name') {
            const cleanNameKey = normalizeSearchInput(rawInput);
            filteredData = baseFiltered.filter(item => (item._searchName || '').includes(cleanNameKey));
        } else {
            const exactInput = normalizeExactAddressInput(rawInput);
            const fallbackInput = normalizeAddressFallbackInput(rawInput);
            const needsExactTry = hasAddressDetail(rawInput);

            if (needsExactTry) {
                const exactMatches = baseFiltered.filter(item => (item._exactAddress || '').includes(exactInput));
                if (exactMatches.length > 0) {
                    filteredData = exactMatches;
                } else {
                    // 查無完全相同地址 -> 退回以路名／村里搜尋
                    let usedKey = fallbackInput;
                    let fallbackMatches = baseFiltered.filter(item => (item._searchAddress || '').includes(usedKey));

                    // 若含「一段／二段...」仍查無結果，再嘗試去掉段數退回主路名（如：中正路二段 -> 中正路）
                    if (fallbackMatches.length === 0) {
                        const roadOnlyKey = usedKey.replace(/[一二三四五六七八九十]+段$/, '');
                        if (roadOnlyKey && roadOnlyKey !== usedKey && roadOnlyKey.length >= 2) {
                            const roadMatches = baseFiltered.filter(item => (item._searchAddress || '').includes(roadOnlyKey));
                            if (roadMatches.length > 0) {
                                usedKey = roadOnlyKey;
                                fallbackMatches = roadMatches;
                            }
                        }
                    }

                    filteredData = fallbackMatches;
                    if (fallbackMatches.length > 0) {
                        fallbackNoticeText = `查無完全相符的地址，以下顯示「${usedKey}」相關機構`;
                    }
                }
            } else {
                filteredData = baseFiltered.filter(item => (item._searchAddress || '').includes(fallbackInput));
            }
        }
    }

    // =========================================
    // 【修改】：三層優先權排序（公立最優先 -> 公設民營次之 -> 其餘機構）
    // =========================================
    const getOwnershipPriority = (ownership) => {
        if (!ownership) return 0;
        if (ownership.includes('公設民營') || ownership.includes('公辦民營')) return 1;
        if (ownership.includes('公')) return 2;
        return 0;
    };

    filteredData.sort((a, b) => {
        return getOwnershipPriority(b.ownership) - getOwnershipPriority(a.ownership);
    });

    // =========================================
    // 【新增】：計算分頁範圍並裁切資料
    // =========================================
    const totalItems = filteredData.length;
    const totalPages = Math.ceil(totalItems / itemsPerPage);

    // 防呆：確保當前頁數不會超出範圍
    if (currentPage > totalPages) currentPage = totalPages || 1;

    // 只抓取該頁的 10 筆資料
    const startIndex = (currentPage - 1) * itemsPerPage;
    const paginatedData = filteredData.slice(startIndex, startIndex + itemsPerPage);

    if (totalItems === 0) {
        resultsList.innerHTML = '<div class="status-msg">目前無符合條件的機構資料</div>';
        document.getElementById('paginationContainer').innerHTML = ''; // 清空分頁
        return;
    }

    resultsList.innerHTML = '';

    // 查無精準地址而自動退回相似路名時，在列表最上方顯示提示
    if (fallbackNoticeText) {
        const noticeEl = document.createElement('div');
        noticeEl.className = 'search-fallback-notice';
        noticeEl.innerHTML = `<i class="fa-solid fa-circle-info"></i> ${fallbackNoticeText}`;
        resultsList.appendChild(noticeEl);
    }

    // 【修改】：把原本的 filteredData.forEach 改成 paginatedData.forEach
    paginatedData.forEach(item => {

        const card = document.createElement('div');
        card.className = 'home-card';

        const ratingHtml = item.rating ? `<div class="rating-tag">評鑑：<span>${item.rating}</span></div>` : '';

        // 1. 五種機構屬性圓形徽章判斷邏輯（先比對細項再比對大類，並相容舊版「私立」）
        let badgeHtml = '';
        if (item.ownership) {
            const own = item.ownership;
            if (own.includes('公設民營') || own.includes('公辦民營')) {
                badgeHtml = `<span class="ownership-badge badge-public-private">委</span>`;
            } else if (own.includes('公')) {
                badgeHtml = `<span class="ownership-badge badge-gov">公</span>`;
            } else if (own.includes('免辦') || own.includes('私')) {
                badgeHtml = `<span class="ownership-badge badge-private">私</span>`;
            } else if (own.includes('附設')) {
                badgeHtml = `<span class="ownership-badge badge-affiliated">附</span>`;
            } else if (own.includes('財團法人')) {
                badgeHtml = `<span class="ownership-badge badge-foundation">財</span>`;
            }
        }

        // 2. Pro 終極產業鎖定防噪與防改名版：動態過濾無效欄位，智慧破解改名金蟬脫殼
        const searchTerms = [];

        // 防呆 1：基本機構名稱
        if (item.name) searchTerms.push(`"${item.name}"`);

        // 防呆 2：智慧掃描備註，相容引號與各種改名寫法（如：原為...、原名...、原"..."改名）
        if (item.note) {
            let oldName = '';

            // 模式 A：抓取雙引號內的所有文字，例如：原"少同老人..."改名
            const matchQuote = item.note.match(/原"([^"]+)"/);
            if (matchQuote && matchQuote[1]) {
                oldName = matchQuote[1];
            } else {
                // 模式 B：抓取關鍵字後方直到標點符號前的文字，例如：原為海森老人... 或 原名海森老人...
                const matchText = item.note.match(/(?:原為|原名)([^，,。\s]+)/);
                if (matchText && matchText[1]) {
                    oldName = matchText[1];
                }
            }

            // 如果成功逼出舊名稱，拔除殘留引號後塞進搜尋池，讓新舊名字並肩作戰！
            if (oldName) {
                const cleanOldName = oldName.replace(/["']/g, '');
                if (cleanOldName) searchTerms.push(`"${cleanOldName}"`);
            }
        }

        // 防呆 3：負責人、電話、地址
        if (item.manager && item.manager !== '未知') searchTerms.push(`"${item.manager}"`);
        if (item.tel) searchTerms.push(`"${item.tel.split('、')[0]}"`); // 遇到多支電話時，只取第一支
        if (item.address && item.address !== '無地址資料') searchTerms.push(`"${item.address}"`);

        // 將有效機構特徵用 OR 串接
        const queryPrefix = searchTerms.join(' OR ');

        // 擴充黑歷史地雷關鍵字（司法級防禦：新增法院、起訴，並涵蓋各式公文標題）
        const dangerKeywords = "違規 OR 裁罰 OR 處分 OR 勞動糾紛 OR 糾紛 OR 洗錢 OR 不當 OR 虐待 OR 疏忽 OR 超收 OR 非法外勞 OR 非法 OR 違反 OR 老福法 OR 不合格 OR 法院 OR 起訴";

        // 核心防護牆：強制網頁必須包含長照相關字眼，杜絕同名負責人的餐廳評價等無關雜訊
        const industryAnchor = "長照 OR 養護 OR 安養 OR 老人福利 OR 老人機構";

        // 最終組合：(機構特徵) AND (地雷關鍵字) AND (產業防護牆)
        const searchQuery = `(${queryPrefix}) (${dangerKeywords}) (${industryAnchor})`;

        const searchKw = encodeURIComponent(searchQuery);
        const violationBtn = `<a href="https://www.google.com/search?q=${searchKw}" class="mini-alert-btn" target="_blank"><i class="fa-solid fa-magnifying-glass"></i> 查詢</a>`;

        // 3. 標準化 Google Map 導航網址（若 address 已含縣市則不重複拼接，同時相容舊版）
        const fullMapAddress = (item.address && item.address !== '無地址資料' && item.city && item.address.includes(item.city))
            ? item.address
            : `${item.city || ''}${item.district && item.district !== '未知區' ? item.district : ''}${item.address || ''}`;
        const mapSearch = encodeURIComponent(fullMapAddress);
        const googleMapUrl = `https://www.google.com/maps/search/?api=1&query=${mapSearch}`;

        // 4. 備註警示邏輯 (如果有備註，啟動卡片變色與紅字提示)
        let noteHtml = '';
        if (item.note && item.note.trim() !== '') {
            card.classList.add('warning-card');
            noteHtml = `<div class="note-alert"><i class="fa-solid fa-triangle-exclamation" style="margin-top:3px;"></i> <span>備註：${item.note}</span></div>`;
        }
        // 5. 服務標籤邏輯 (如果有安養、養護等，生成綠色小膠囊)
        let tagsHtml = '';
        if (item.types && item.types.length > 0) {
            const tagSpans = item.types.map(t => `<span class="tag">${t}</span>`).join('');
            tagsHtml = `<div class="service-tags">${tagSpans}</div>`;
        }

        // 確保電話撥打功能只抓取第一支電話 (防止「、」導致無法撥號)
        const firstTel = item.tel ? item.tel.split('、')[0] : '';

        // 加入一個 6px 高度的隱藏區塊來撐開微小間距
        const displayTel = item.tel ? item.tel.replace(/、/g, '<br><span style="display:block; height:6px;"></span>') : '';

        card.innerHTML = `
            <div class="card-summary">
                <div class="info-primary">
                    <h2 class="home-name">${badgeHtml}${item.name}${tagsHtml}</h2>
                    ${ratingHtml}
                </div>
                ${noteHtml} 
                <div class="bed-status" style="margin-top: 12px;">
                    <span class="label">可入住：</span>
                    <span class="count highlight">${item.available_beds}</span> 
                    <span class="total">/ ${item.total_beds} 床</span>
                </div>
                <div class="expand-hint"><i class="fa-solid fa-chevron-down"></i> 詳細資訊</div>
            </div>
            
            <div class="card-details">
                <div class="detail-item flex-between">
                    <div class="manager-box">
                        <i class="fa-solid fa-user-tie"></i> 負責人：<span class="manager">${item.manager}</span> 
                        <span class="desktop-divider"> | </span> 
                        <span class="establish-box">立案日期：<span class="establish">${item.establish_date || '未知'}</span></span>
                    </div>
                    <div class="tax-box">
                        ${violationBtn}
                    </div>
                </div>
                
                <div class="action-grid">
    <!-- onclick 依然傳入 firstTel 確保撥打正確，顯示的電話改為 displayTel 實現換行 -->
    <a href="#" class="action-btn tel-link" onclick="openCallModal(event, '${item.name}', '${firstTel}')">
        <span class="btn-label"><i class="fa-solid fa-phone"></i> 電話：</span><span class="tel">${displayTel}</span>
    </a>
    <a href="${googleMapUrl}" class="action-btn map-link" target="_blank">
        <span class="btn-label"><i class="fa-solid fa-location-dot"></i> 地圖：</span><span class="address">${item.address}</span>
    </a>
</div>
                <div class="update-time" style="margin-top:16px;">資料更新：${item.update}</div>
            </div>
        `;
        resultsList.appendChild(card);
    });

    // 【新增】：呼叫分頁按鈕生成函數
    renderPagination(totalPages);
}

// =========================================
// 新增：渲染分頁按鈕函數
// =========================================
function renderPagination(totalPages) {
    const container = document.getElementById('paginationContainer');

    // 如果只有一頁或沒有資料，就不顯示分頁區塊
    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }

    const isFirstPage = currentPage === 1;
    const isLastPage = currentPage === totalPages;

    container.innerHTML = `
        <button id="prevPageBtn" class="page-btn" ${isFirstPage ? 'disabled' : ''}>上一頁</button>
        <span class="page-info">第 ${currentPage} / ${totalPages} 頁</span>
        <button id="nextPageBtn" class="page-btn" ${isLastPage ? 'disabled' : ''}>下一頁</button>
    `;

    // 綁定「上一頁」點擊事件
    const prevBtn = document.getElementById('prevPageBtn');
    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            if (currentPage > 1) {
                currentPage--;
                const city = document.getElementById('citySelect').value;
                const district = document.getElementById('districtSelect').value;
                renderCards(city, district);
                // 自動往上捲動到卡片最上方，提升閱讀體驗
                document.getElementById('resultsList').scrollIntoView({ behavior: 'smooth' });
            }
        });
    }

    // 綁定「下一頁」點擊事件
        const nextBtn = document.getElementById('nextPageBtn');
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                if (currentPage < totalPages) {
                    currentPage++;
                    const city = document.getElementById('citySelect').value;
                    const district = document.getElementById('districtSelect').value;
                    renderCards(city, district);
                    // 自動往上捲動到卡片最上方
                    document.getElementById('resultsList').scrollIntoView({ behavior: 'smooth' });
                }
            });
        }
    }
